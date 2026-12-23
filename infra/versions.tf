terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }

  # ----------------------------------------------------------------------------
  # Remote State (Production Recommended)
  # Uncomment after bootstrapping an encrypted S3 bucket + DynamoDB lock table:
  #
  # backend "s3" {
  #   bucket         = "your-org-partyarcade-tfstate"
  #   key            = "prod/terraform.tfstate"
  #   region         = "eu-north-1"
  #   dynamodb_table = "partyarcade-tf-locks"
  #   encrypt        = true
  # }
  # ----------------------------------------------------------------------------
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = var.project_name
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}
