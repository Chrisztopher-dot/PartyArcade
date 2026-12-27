#!/usr/bin/env node
/**
 * Pre-push & CI security scanner for PartyArcade.
 * Checks for:
 *  - High-confidence secret patterns (AWS keys, private keys, API tokens, credential URLs)
 *  - Accidental VITE_* public env vars containing secret/key/token/password names
 *  - Stray sensitive files (*.pem, *.key, *.crt, *.tfstate, *.tfvars)
 *  - Required .gitignore rules
 *  - Local .env file permissions (must not be group/world readable)
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const IGNORE_DIRS = new Set([
  'node_modules',
  '.git',
  '.terraform',
  'dist',
  'build',
  'coverage',
  'test-results',
  'playwright-report',
]);
const IGNORE_FILES = new Set([
  'package-lock.json',
  '.terraform.lock.hcl',
  '.env',
  '.env.example',
  'terraform.tfvars.example',
  'security-check.mjs',
]);

const FORBIDDEN_FILE_REGEX = /\.(?:pem|key|crt|csr|p12|pfx|jks|keystore|tfstate|tfvars|rdb)$/i;
// Public client vars matching SECRET/KEY/TOKEN/PASSWORD/CREDENTIAL/PRIVATE are forbidden.
// Note: VITE_SENTRY_DSN is intentionally allowed — a Sentry DSN is a public ingest URL,
// whereas SENTRY_AUTH_TOKEN / SENTRY_SECRET remain strictly blocked.
const UNSAFE_VITE_ENV_REGEX = /^VITE_[A-Z0-9_]*(?:SECRET|KEY|TOKEN|PASSWORD|CREDENTIAL|PRIVATE)[A-Z0-9_]*=/gm;

const PATTERNS = [
  { name: 'AWS Access Key ID', regex: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'Private Key Header', regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH |PGP )?PRIVATE KEY-----/g },
  { name: 'GitHub Token', regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36}\b/g },
  { name: 'OpenAI / LLM Secret Key', regex: /\bsk-[A-Za-z0-9_-]{24,}\b/g },
  { name: 'Slack Token', regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g },
  {
    name: 'Hardcoded Redis Password URL',
    regex: /rediss?:\/\/[^:\s]*:(?!\$\{|STRONG_PASSWORD|PLACEHOLDER)[^@\s]{6,}@(?!.*example\.com)/gi,
  },
  { name: 'Google API Key', regex: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'Unsafe VITE_* Secret Variable', regex: UNSAFE_VITE_ENV_REGEX },
];

const findings = [];

function scanDir(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!IGNORE_DIRS.has(entry.name)) {
        scanDir(path.join(dir, entry.name));
      }
      continue;
    }

    const fullPath = path.join(dir, entry.name);
    const relPath = path.relative(ROOT, fullPath);

    if (
      !IGNORE_FILES.has(entry.name) &&
      (FORBIDDEN_FILE_REGEX.test(entry.name) || entry.name === 'credentials.json')
    ) {
      findings.push({ file: relPath, rule: 'Sensitive key/state file present in repo tree' });
      continue;
    }

    if (IGNORE_FILES.has(entry.name)) continue;
    const isSpecialFile = entry.name === 'Dockerfile' || entry.name === 'Caddyfile';
    if (!isSpecialFile && !/\.(ts|tsx|js|jsx|mjs|cjs|json|yml|yaml|tf|tfvars|md|conf|sh|env|rs|toml|html)$/.test(entry.name)) {
      continue;
    }

    const content = fs.readFileSync(fullPath, 'utf8');
    for (const { name, regex } of PATTERNS) {
      regex.lastIndex = 0;
      if (regex.test(content)) {
        findings.push({ file: relPath, rule: name });
      }
    }
  }
}

scanDir(ROOT);

// Verify .env permissions locally (Unix)
const envPath = path.join(ROOT, '.env');
if (fs.existsSync(envPath)) {
  const mode = fs.statSync(envPath).mode & 0o777;
  if ((mode & 0o077) !== 0) {
    findings.push({
      file: '.env',
      rule: `Overly permissive mode ${mode.toString(8)} — run "chmod 600 .env"`,
    });
  }
  // Verify no VITE_* secret names inside .env either (without printing any values!)
  const envContent = fs.readFileSync(envPath, 'utf8');
  UNSAFE_VITE_ENV_REGEX.lastIndex = 0;
  if (UNSAFE_VITE_ENV_REGEX.test(envContent)) {
    findings.push({ file: '.env', rule: 'Unsafe VITE_* secret variable name found in .env' });
  }
}

// Verify critical files are listed in .gitignore
const gitignorePath = path.join(ROOT, '.gitignore');
const gitignore = fs.existsSync(gitignorePath) ? fs.readFileSync(gitignorePath, 'utf8') : '';
for (const required of ['.env', '*.tfvars', '*.tfstate', '*.pem', '*.key']) {
  if (!gitignore.includes(required)) {
    findings.push({ file: '.gitignore', rule: `Missing required ignore pattern: ${required}` });
  }
}

if (findings.length > 0) {
  console.error('❌ Security check failed — potential sensitive data detected:');
  for (const f of findings) {
    console.error(`  - ${f.file}: ${f.rule}`);
  }
  process.exit(1);
}

console.log('✅ Security check passed — no secrets, stray keys, or unsafe configs found.');
