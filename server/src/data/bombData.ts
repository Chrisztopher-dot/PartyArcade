import crypto from 'node:crypto';
import type { Language } from '../types.js';
import { DRAW_WORDS, IMPOSTER_WORDS } from './wordLists.js';

export const BOMB_COMBOS: Record<Language, string[]> = {
  sv: [
    'ST', 'EN', 'AN', 'AR', 'ER', 'OR', 'IN', 'OM', 'SK', 'BR',
    'TR', 'KA', 'LA', 'GR', 'BL', 'FL', 'PR', 'SP', 'AT', 'DE',
    'VI', 'ÄR', 'ÅR', 'ÖR', 'ÖP', 'AL', 'EL', 'IL', 'UN', 'UT',
    'MA', 'SO', 'KO', 'PO', 'FI', 'LI', 'RI', 'SA', 'TA', 'VA',
  ],
  en: [
    'ST', 'TH', 'ER', 'AN', 'IN', 'CH', 'SH', 'TR', 'GR', 'BR',
    'PL', 'CL', 'SP', 'EN', 'AT', 'OR', 'ON', 'AR', 'LE', 'AL',
    'OW', 'CA', 'RE', 'LI', 'MA', 'CO', 'PO', 'RO', 'SE', 'TE',
    'UN', 'UP', 'EX', 'IC', 'IT', 'ND', 'NT', 'ES', 'IS', 'OU',
  ],
};

const EXTRA_SV_WORDS = [
  'äpple', 'banan', 'blomma', 'böcker', 'bostad', 'buss', 'cykel', 'dator', 'dröm', 'enkel',
  'fika', 'fiska', 'fjäll', 'flicka', 'fotboll', 'frukost', 'fågel', 'gata', 'glass', 'glädje',
  'grupp', 'gräva', 'grön', 'gurka', 'gädda', 'havet', 'hjälp', 'hjärta', 'himmel', 'hund',
  'höst', 'isbjörn', 'jacka', 'kaffe', 'kalas', 'kamrat', 'kanel', 'karta', 'katt', 'knapp',
  'krona', 'kudde', 'kväll', 'kämpa', 'köpa', 'lampa', 'lejon', 'liten', 'lycka', 'lärare',
  'lök', 'mamma', 'mellan', 'mjuk', 'mjölk', 'moln', 'morgon', 'musik', 'måne', 'människa',
  'natt', 'natur', 'nyhet', 'ost', 'pappa', 'penna', 'piano', 'pizza', 'plats', 'pojke',
  'prata', 'present', 'promenad', 'päron', 'radio', 'regn', 'resa', 'rolig', 'rummet', 'röd',
  'saft', 'sallad', 'samma', 'sand', 'sjuk', 'sjö', 'skala', 'skola', 'skratt', 'skugga',
  'skåp', 'slott', 'sluta', 'smör', 'snabb', 'snäll', 'snö', 'soffa', 'solen', 'sommar',
  'soppa', 'spela', 'språk', 'stark', 'stjärna', 'stol', 'stor', 'strand', 'stuga', 'städ',
  'svart', 'svenska', 'sång', 'tallrik', 'tanke', 'telefon', 'tidning', 'tiger', 'tomat', 'trappa',
  'träd', 'trött', 'tunga', 'täcke', 'tåg', 'undra', 'utveckla', 'vacker', 'varm', 'vatten',
  'vecka', 'viktig', 'vinter', 'vispa', 'vän', 'vänlig', 'vänta', 'väska', 'växt', 'yoghurt',
  'ägg', 'älska', 'ängel', 'äta', 'öppen', 'öva', 'öring', 'ödla', 'stjärna', 'första',
  'bästa', 'sista', 'nästa', 'många', 'långa', 'stora', 'goda', 'glada', 'bra', 'barn',
  'bro', 'bord', 'brev', 'bröd', 'dörr', 'eld', 'får', 'färg', 'glas', 'golv', 'gran',
  'gris', 'hall', 'hand', 'häst', 'jord', 'jul', 'kjol', 'kniv', 'koja', 'kopp', 'korg',
  'kung', 'kvarn', 'kyss', 'ljud', 'ljus', 'luft', 'mat', 'myr', 'orm', 'ostkaka', 'plommon',
  'ris', 'salt', 'sax', 'sko', 'sked', 'skog', 'smultron', 'spis', 'sten', 'stövlar', 'säng',
  'tak', 'tält', 'ull', 'varg', 'vind', 'väg', 'åker', 'ål', 'åsna', 'älg', 'öga', 'öra',
  'stål', 'städare', 'bäst', 'lära', 'bära', 'kära', 'svår', 'får', 'mår', 'går', 'står',
  'öppna', 'köpa', 'löpa', 'söka', 'röda', 'söta', 'möta', 'blå', 'grå', 'små', 'påse',
  'tårta', 'vår', 'hår', 'tår', 'dår', 'spår', 'spricka', 'springa', 'skrika', 'skratta',
  'arbete', 'atlet', 'avslut', 'deltaga', 'energi', 'fabrik', 'fantasi', 'farlig', 'fest',
  'figur', 'film', 'fisk', 'fjäder', 'flaska', 'fluga', 'flyg', 'forskare', 'frihet', 'fråga',
  'gaffel', 'garage', 'garderob', 'gast', 'gissa', 'guld', 'gympa', 'göra', 'hemma', 'historia',
  'hjälte', 'hoppa', 'huvud', 'hål', 'idé', 'insekter', 'internet', 'jordgubbe', 'kamera',
  'kapsel', 'karaktär', 'klocka', 'komet', 'kompis', 'konst', 'kropp', 'kultur', 'lagom',
  'landet', 'leka', 'lektion', 'lista', 'längta', 'makaroner', 'maskin', 'medicin', 'melodi',
  'midsommar', 'minne', 'morot', 'museum', 'mönster', 'nyckel', 'näsa', 'ocean', 'område',
  'ormbunke', 'ostbåge', 'paket', 'pall', 'pandor', 'papper', 'paraply', 'park', 'paus',
  'pingvin', 'planet', 'planta', 'polare', 'polis', 'potatis', 'prins', 'projekt', 'pussel',
  'raket', 'ramen', 'regnbåge', 'restaurang', 'robot', 'rymd', 'räka', 'räv', 'samtal', 'sandstrand',
  'siffra', 'skatt', 'skidåkning', 'sköldpadda', 'slang', 'smaka', 'snigel', 'snöflinga', 'spel',
  'spindel', 'spöke', 'staket', 'staty', 'stopp', 'storm', 'ström', 'svar', 'svamp', 'säl',
  'tabell', 'tavla', 'teater', 'teleskop', 'tenta', 'termin', 'tivoli', 'toffel', 'topp', 'torg',
  'traktor', 'trollet', 'trädgård', 'tröja', 'tunnel', 'tävling', 'uggla', 'utmaning', 'valp',
  'vandring', 'vante', 'varma', 'veckodag', 'vikt', 'villa', 'vinbär', 'vinst', 'violin', 'vits',
  'vulkan', 'våffla', 'våg', 'väder', 'vägg', 'äpplepaj', 'äventyr', 'öken', 'östersjön',
];

const EXTRA_EN_WORDS = [
  'about', 'above', 'actor', 'after', 'again', 'air', 'alarm', 'album', 'alert', 'alien',
  'alive', 'alley', 'allow', 'alone', 'along', 'amber', 'anchor', 'angel', 'angle', 'angry',
  'animal', 'ankle', 'answer', 'apple', 'apron', 'arcade', 'arena', 'argue', 'armor', 'arrow',
  'artist', 'asset', 'atlas', 'attic', 'audio', 'author', 'autumn', 'award', 'bacon', 'badge',
  'bagel', 'baker', 'balloon', 'banana', 'band', 'bank', 'banner', 'barrel', 'basket', 'beach',
  'beacon', 'beans', 'beard', 'beast', 'beauty', 'berry', 'bicycle', 'bird', 'biscuit', 'blanket',
  'blast', 'blend', 'block', 'bloom', 'board', 'boat', 'bonus', 'book', 'boost', 'border',
  'bottle', 'bounce', 'brain', 'branch', 'brave', 'bread', 'break', 'breath', 'breeze', 'brick',
  'bridge', 'bright', 'bring', 'broad', 'brook', 'broom', 'brown', 'brush', 'bubble', 'bucket',
  'budget', 'build', 'bullet', 'burger', 'butter', 'button', 'cabin', 'cable', 'cactus', 'camera',
  'campus', 'candle', 'candy', 'cannon', 'canoe', 'canyon', 'capital', 'captain', 'caramel', 'carbon',
  'carpet', 'carrot', 'castle', 'casual', 'catch', 'cattle', 'cavern', 'celery', 'center', 'cereal',
  'chain', 'chair', 'chalk', 'chance', 'change', 'channel', 'charge', 'charm', 'chart', 'chase',
  'cheese', 'cherry', 'chess', 'chest', 'chicken', 'child', 'chilli', 'chimney', 'choice', 'choose',
  'church', 'cinema', 'circle', 'circus', 'city', 'claim', 'clamp', 'class', 'clean', 'clear',
  'clever', 'climb', 'clock', 'close', 'cloth', 'cloud', 'clown', 'clover', 'cluster', 'coach',
  'coast', 'cobalt', 'coconut', 'coffee', 'coin', 'collar', 'color', 'column', 'combat', 'comet',
  'comfort', 'comic', 'common', 'compass', 'concert', 'cookie', 'copper', 'coral', 'corner', 'cosmic',
  'cotton', 'couch', 'count', 'course', 'cousin', 'cover', 'craft', 'crane', 'crash', 'crater',
  'cream', 'create', 'credit', 'creek', 'crest', 'cricket', 'crisp', 'cross', 'crown', 'crumb',
  'crystal', 'cupcake', 'curtain', 'custom', 'cycle', 'dagger', 'daily', 'daisy', 'dance', 'danger',
  'dealer', 'debate', 'decade', 'deep', 'deer', 'desert', 'design', 'desk', 'detail', 'device',
  'diamond', 'dinner', 'direct', 'disco', 'doctor', 'dollar', 'dolphin', 'donut', 'door', 'double',
  'dragon', 'drama', 'drawer', 'dream', 'dress', 'drift', 'drill', 'drink', 'drive', 'drone',
  'drum', 'duck', 'dust', 'eagle', 'earth', 'echo', 'editor', 'effect', 'effort', 'elbow',
  'elder', 'eleven', 'ember', 'empire', 'empty', 'energy', 'engine', 'enjoy', 'enter', 'entry',
  'equal', 'error', 'escape', 'essay', 'event', 'every', 'exact', 'exam', 'excite', 'exist',
  'expert', 'extra', 'fable', 'fabric', 'factor', 'fairy', 'falcon', 'family', 'famous', 'fancy',
  'farmer', 'fashion', 'faster', 'father', 'faucet', 'feather', 'fellow', 'fence', 'ferry', 'fetch',
  'field', 'fiesta', 'fight', 'figure', 'filter', 'final', 'finger', 'finish', 'fire', 'first',
  'fisher', 'flame', 'flash', 'flavor', 'flight', 'float', 'flood', 'floor', 'flour', 'flower',
  'flute', 'focus', 'folder', 'follow', 'forest', 'forget', 'format', 'fossil', 'fountain', 'frame',
  'friend', 'fridge', 'frost', 'frozen', 'fruit', 'funny', 'future', 'gadget', 'galaxy', 'gallery',
  'gamble', 'game', 'garage', 'garden', 'garlic', 'gather', 'gentle', 'geyser', 'ghost', 'giant',
  'ginger', 'giraffe', 'glacier', 'glance', 'glass', 'glide', 'glitter', 'globe', 'glory', 'glove',
  'goblin', 'golden', 'gopher', 'gossip', 'grace', 'grade', 'grain', 'grand', 'grant', 'grape',
  'graph', 'grasp', 'grass', 'gravel', 'green', 'greet', 'grill', 'ground', 'group', 'growth',
  'guard', 'guess', 'guest', 'guide', 'guitar', 'gutter', 'habit', 'hammer', 'handle', 'hanger',
  'happy', 'harbor', 'harvest', 'hat', 'hazard', 'health', 'heart', 'hearth', 'heater', 'heaven',
  'heavy', 'helmet', 'helper', 'heroic', 'hidden', 'highway', 'hockey', 'holder', 'hollow', 'honey',
  'honest', 'horror', 'horse', 'hotel', 'house', 'human', 'humor', 'hungry', 'hunter', 'hurry',
  'icicle', 'icon', 'ideal', 'igloo', 'image', 'impact', 'import', 'income', 'index', 'indoor',
  'infant', 'inject', 'injury', 'insect', 'inside', 'island', 'jacket', 'jaguar', 'jar', 'jester',
  'jewel', 'jigsaw', 'jockey', 'joker', 'jolly', 'journal', 'journey', 'judge', 'juice', 'jumper',
  'jungle', 'junior', 'karate', 'kayak', 'keeper', 'kernel', 'kettle', 'keyboard', 'kidney', 'kindness',
  'king', 'kitchen', 'kitten', 'knight', 'knock', 'ladder', 'ladle', 'lagoon', 'lamp', 'lantern',
  'laptop', 'laser', 'laugh', 'launch', 'lavish', 'lawyer', 'layer', 'leader', 'league', 'learn',
  'leather', 'legacy', 'legend', 'lemon', 'lentil', 'lesson', 'letter', 'level', 'lever', 'library',
  'light', 'lilac', 'limit', 'linen', 'lion', 'liquid', 'listen', 'little', 'lizard', 'lobby',
  'lobster', 'local', 'locker', 'logic', 'locket', 'london', 'lonely', 'lounge', 'lovely', 'loyal',
  'lucky', 'lumber', 'lunch', 'lyric', 'machine', 'magic', 'magnet', 'magpie', 'maiden', 'maker',
  'mammal', 'mango', 'mantle', 'manual', 'maple', 'marble', 'margin', 'market', 'marshmallow', 'mascot',
  'master', 'match', 'matrix', 'matter', 'meadow', 'medal', 'media', 'melody', 'melon', 'member',
  'memory', 'mentor', 'merit', 'metal', 'meteor', 'method', 'middle', 'mighty', 'miller', 'mineral',
  'mirror', 'mitten', 'mobile', 'model', 'modern', 'moment', 'money', 'monkey', 'month', 'morning',
  'morsel', 'mortar', 'mother', 'motion', 'motor', 'mount', 'mouse', 'mouth', 'movie', 'muffin',
  'muscle', 'museum', 'music', 'mustard', 'mutual', 'mystic', 'napkin', 'narrow', 'nation', 'native',
  'nature', 'nautical', 'nebula', 'nectar', 'needle', 'nephew', 'nerve', 'nested', 'nettle', 'network',
  'neural', 'nickel', 'niece', 'night', 'nimble', 'noodle', 'normal', 'north', 'notice', 'notion',
  'novel', 'number', 'nutmeg', 'object', 'ocean', 'office', 'olive', 'omega', 'onion', 'online',
  'opera', 'option', 'orange', 'orbit', 'orchid', 'order', 'organ', 'origin', 'ostrich', 'other',
  'otter', 'outfit', 'output', 'oven', 'owner', 'oxygen', 'oyster', 'packet', 'paddle', 'padlock',
  'palace', 'pallet', 'paltry', 'panther', 'paper', 'parade', 'parcel', 'parent', 'parish', 'park',
  'parrot', 'parse', 'party', 'pasta', 'pastel', 'patch', 'path', 'patrol', 'pattern', 'pause',
  'peach', 'peanut', 'pearl', 'pebble', 'pedal', 'pencil', 'pepper', 'period', 'permit', 'person',
  'petal', 'phone', 'photo', 'piano', 'pickle', 'picnic', 'piece', 'pigeon', 'pillow', 'pilot',
  'pine', 'pirate', 'pistol', 'pitch', 'pixel', 'pizza', 'place', 'plain', 'plane', 'planet',
  'plant', 'plate', 'player', 'plaza', 'please', 'pledge', 'plenty', 'plough', 'pocket', 'poem',
  'point', 'poison', 'polar', 'police', 'policy', 'polish', 'polite', 'pollen', 'pond', 'poodle',
  'portal', 'poster', 'potato', 'potter', 'pouch', 'powder', 'power', 'praise', 'prefer', 'press',
  'pretty', 'price', 'pride', 'prince', 'print', 'prism', 'prison', 'prize', 'probe', 'profit',
  'prompt', 'proof', 'proper', 'proud', 'prune', 'public', 'puddle', 'puffin', 'pulse', 'pump',
  'puppy', 'purple', 'puzzle', 'python', 'quartz', 'queen', 'query', 'quest', 'queue', 'quick',
  'quiet', 'quilt', 'quiver', 'rabbit', 'racket', 'radar', 'radio', 'radish', 'radius', 'raffle',
  'raft', 'rain', 'rainbow', 'raisin', 'rally', 'ramble', 'ranch', 'random', 'ranger', 'rapid',
  'rather', 'ratio', 'raven', 'razor', 'reach', 'react', 'reader', 'ready', 'realm', 'reason',
  'reboot', 'recipe', 'record', 'redeem', 'reduce', 'reform', 'refuse', 'region', 'regret', 'reject',
  'relate', 'relax', 'relic', 'relief', 'remain', 'remark', 'remote', 'remove', 'render', 'rental',
  'repair', 'repeat', 'reply', 'report', 'rescue', 'reset', 'resort', 'result', 'retail', 'retain',
  'retro', 'return', 'reveal', 'review', 'reward', 'rhythm', 'ribbon', 'riddle', 'rider', 'ridge',
  'rifle', 'right', 'ripple', 'risen', 'river', 'roach', 'roast', 'robin', 'robot', 'rocket',
  'rodeo', 'roller', 'roof', 'roost', 'roster', 'rotor', 'rough', 'round', 'route', 'rover',
  'royal', 'rubber', 'rubble', 'rudder', 'rugby', 'ruler', 'rumble', 'runner', 'rush', 'rustic',
  'saddle', 'safari', 'safety', 'saffron', 'sailing', 'saint', 'salad', 'salary', 'salmon', 'saloon',
  'sample', 'sandal', 'sandy', 'sanity', 'saturn', 'sauce', 'saucer', 'savage', 'save', 'saving',
  'scale', 'scarf', 'scary', 'scene', 'scent', 'school', 'science', 'scoop', 'scope', 'score',
  'scout', 'scrap', 'screen', 'script', 'scroll', 'search', 'season', 'second', 'secret', 'sector',
  'secure', 'seed', 'seeker', 'select', 'seller', 'senior', 'sense', 'sensor', 'sequel', 'series',
  'server', 'settle', 'seven', 'shadow', 'shaft', 'shaker', 'shape', 'share', 'shark', 'sharp',
  'sheep', 'sheet', 'shelf', 'shell', 'shield', 'shift', 'shine', 'shirt', 'shock', 'shoot',
  'shore', 'short', 'shout', 'shovel', 'shower', 'shrimp', 'shrub', 'shrug', 'shutter', 'shy',
  'signal', 'silent', 'silver', 'simple', 'singer', 'single', 'sister', 'sketch', 'skill', 'skipper',
  'skull', 'slate', 'sleeve', 'slice', 'slide', 'slope', 'smart', 'smell', 'smile', 'smoke',
  'smooth', 'snack', 'snail', 'snake', 'snore', 'snow', 'soccer', 'social', 'socket', 'sofa',
  'solar', 'solid', 'solve', 'sonar', 'song', 'sorry', 'sound', 'source', 'space', 'spade',
  'spare', 'spark', 'spawn', 'speak', 'spear', 'speed', 'spell', 'sphere', 'spice', 'spider',
  'spike', 'spine', 'spiral', 'spirit', 'splash', 'split', 'sponge', 'spoon', 'sport', 'spray',
  'spread', 'spring', 'sprint', 'sprite', 'sprout', 'square', 'squash', 'squid', 'stable', 'stack',
  'staff', 'stage', 'stain', 'stair', 'stamp', 'stand', 'staple', 'stare', 'start', 'state',
  'static', 'statue', 'steady', 'steak', 'steam', 'steel', 'steep', 'steer', 'stem', 'stereo',
  'stick', 'still', 'sting', 'stitch', 'stock', 'stone', 'stool', 'stop', 'store', 'storm',
  'story', 'stove', 'strain', 'strand', 'strap', 'straw', 'stream', 'street', 'stress', 'strict',
  'stride', 'strike', 'string', 'strip', 'stripe', 'strong', 'studio', 'study', 'stuff', 'stump',
  'style', 'sugar', 'summer', 'summit', 'sun', 'sunday', 'sunset', 'super', 'supply', 'sure',
  'surf', 'surge', 'survey', 'sushi', 'swamp', 'sway', 'sweat', 'sweep', 'sweet', 'swift',
  'swim', 'swing', 'switch', 'sword', 'symbol', 'syrup', 'system', 'table', 'tablet', 'tackle',
  'taco', 'tag', 'tail', 'talent', 'talk', 'tame', 'tangle', 'target', 'taste', 'tattoo',
  'tavern', 'teach', 'team', 'teapot', 'tease', 'teller', 'temple', 'tender', 'tennis', 'tent',
  'term', 'terra', 'test', 'thank', 'theme', 'theory', 'thick', 'thief', 'thing', 'think',
  'third', 'thirst', 'thorn', 'though', 'thread', 'threat', 'three', 'thrill', 'thrive', 'throat',
  'throne', 'throw', 'thumb', 'thunder', 'ticket', 'tidal', 'tiger', 'tight', 'timber', 'timer',
  'tingle', 'tissue', 'title', 'toast', 'today', 'token', 'tomato', 'tomb', 'tongue', 'tonic',
  'tools', 'tooth', 'topic', 'torch', 'torque', 'total', 'touch', 'tough', 'tower', 'town',
  'trace', 'track', 'trade', 'trail', 'train', 'trait', 'tramp', 'trash', 'travel', 'treat',
  'trend', 'trial', 'tribe', 'trick', 'trim', 'triple', 'tripod', 'troop', 'trophy', 'truck',
  'trust', 'truth', 'tulip', 'tunnel', 'turbo', 'turkey', 'turn', 'turtle', 'tutor', 'tweak',
  'twice', 'twig', 'twist', 'type', 'ultra', 'umber', 'umpire', 'uncle', 'under', 'unfair',
  'union', 'unique', 'unit', 'unity', 'unpack', 'unread', 'unseen', 'update', 'upload', 'upper',
  'upset', 'urban', 'urgent', 'usage', 'useful', 'usual', 'utopia', 'valley', 'value', 'valve',
  'vanish', 'vapor', 'variety', 'vault', 'vector', 'velvet', 'vendor', 'venue', 'verge', 'verify',
  'verse', 'vessel', 'vest', 'viable', 'video', 'view', 'villa', 'vinyl', 'violet', 'violin',
  'viper', 'viral', 'virtual', 'virtue', 'virus', 'vision', 'visit', 'vista', 'vital', 'vivid',
  'vocal', 'voice', 'volume', 'voting', 'voyage', 'waffle', 'wagon', 'waist', 'wait', 'wake',
  'walk', 'wallet', 'walnut', 'walrus', 'wander', 'ward', 'warm', 'warn', 'wash', 'wasp',
  'watch', 'water', 'wave', 'wealth', 'weapon', 'wear', 'weave', 'web', 'wedge', 'week',
  'weight', 'weird', 'welcome', 'west', 'whale', 'wheat', 'wheel', 'when', 'where', 'while',
  'whisper', 'white', 'whole', 'whose', 'wide', 'width', 'wild', 'willow', 'wind', 'window',
  'wing', 'wink', 'winner', 'winter', 'wire', 'wisdom', 'wise', 'wish', 'witch', 'within',
  'wizard', 'wolf', 'woman', 'wonder', 'wood', 'word', 'work', 'world', 'worm', 'worry',
  'worth', 'would', 'wound', 'wrap', 'wreck', 'wrist', 'write', 'wrong', 'yacht', 'yard',
  'yarn', 'year', 'yeast', 'yellow', 'yield', 'yogurt', 'yolk', 'young', 'youth', 'zebra',
  'zero', 'zest', 'zigzag', 'zinc', 'zone', 'zoom',
];

function buildDictionary(lang: Language, extra: string[]): Set<string> {
  const set = new Set<string>();
  const add = (raw: string) => {
    const clean = raw.trim().normalize('NFC').toLowerCase();
    if (clean.length < 3) return;
    if (clean.includes(' ')) {
      for (const part of clean.split(/\s+/)) {
        if (part.length >= 3) set.add(part);
      }
      return;
    }
    set.add(clean);
  };
  for (const w of extra) add(w);
  for (const cat of DRAW_WORDS[lang]) {
    for (const w of cat.words) add(w);
  }
  for (const cat of IMPOSTER_WORDS[lang]) {
    for (const w of cat.words) add(w);
  }
  return set;
}

export const BOMB_DICTIONARY: Record<Language, Set<string>> = {
  sv: buildDictionary('sv', EXTRA_SV_WORDS),
  en: buildDictionary('en', EXTRA_EN_WORDS),
};

export function pickRandomCombo(lang: Language, previousCombo?: string): string {
  const pool = BOMB_COMBOS[lang];
  const filtered = previousCombo ? pool.filter((c) => c !== previousCombo) : pool;
  const list = filtered.length > 0 ? filtered : pool;
  return list[crypto.randomInt(0, list.length)];
}

export function normalizeBombWord(raw: string): string {
  return raw.trim().normalize('NFC').toLowerCase();
}

export type BombValidationResult =
  | { ok: true; word: string; source: 'dict' | 'fallback' }
  | { ok: false; reason: 'INVALID_CHARS' | 'TOO_SHORT' | 'MISSING_COMBO' | 'ALREADY_USED' | 'NOT_A_WORD' };

const SV_WORD_RE = /^[a-zåäöé]+(?:-[a-zåäöé]+)*$/i;
const EN_WORD_RE = /^[a-z]+(?:-[a-z]+)*$/i;
const VOWEL_RE = /[aeiouyåäöé]/i;
const TRIPLE_SAME_RE = /(.)\1\1/i;

/**
 * Validates a player's Ordbomb submission against the language dictionary
 * with a sensible fallback heuristic so legitimate inflections/compounds
 * aren't unfairly rejected while blocking gibberish and combo spam.
 */
export function validateBombWord(
  rawWord: string,
  combo: string,
  lang: Language,
  usedWords: string[]
): BombValidationResult {
  const word = normalizeBombWord(rawWord);
  if (word.length < 3 || word.length > 28) {
    return { ok: false, reason: 'TOO_SHORT' };
  }
  const re = lang === 'sv' ? SV_WORD_RE : EN_WORD_RE;
  if (!re.test(word)) {
    return { ok: false, reason: 'INVALID_CHARS' };
  }
  const normCombo = combo.trim().normalize('NFC').toLowerCase();
  if (!word.includes(normCombo)) {
    return { ok: false, reason: 'MISSING_COMBO' };
  }
  if (usedWords.includes(word)) {
    return { ok: false, reason: 'ALREADY_USED' };
  }
  if (BOMB_DICTIONARY[lang].has(word)) {
    return { ok: true, word, source: 'dict' };
  }
  // Fallback validation: reject obvious gibberish (no vowels, triple repeats, pure combo repeats)
  // Check triple repeats on the raw hyphenated word so valid compounds like "glass-strut" pass.
  const stripped = word.replaceAll('-', '');
  if (
    stripped.length < 3 ||
    stripped === normCombo ||
    stripped === normCombo + normCombo ||
    !VOWEL_RE.test(stripped) ||
    TRIPLE_SAME_RE.test(word)
  ) {
    return { ok: false, reason: 'NOT_A_WORD' };
  }
  return { ok: true, word, source: 'fallback' };
}
