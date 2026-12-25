export type BejiePack = 'faces' | 'hands' | 'items';

export interface BejieItem {
  id: string;
  shortcode: string;
  label: string;
  src: string;
  pack: BejiePack;
}

export const BEJIE_FACES: BejieItem[] = [
  // Row 1
  { id: 'bejie_cute', shortcode: ':bejie_cute:', label: 'Cute', src: '/bejies/bejie_cute.png', pack: 'faces' },
  { id: 'bejie_cheer', shortcode: ':bejie_cheer:', label: 'Cheer', src: '/bejies/bejie_cheer.png', pack: 'faces' },
  { id: 'bejie_cool', shortcode: ':bejie_cool:', label: 'Cool', src: '/bejies/bejie_cool.png', pack: 'faces' },
  { id: 'bejie_cry', shortcode: ':bejie_cry:', label: 'Cry', src: '/bejies/bejie_cry.png', pack: 'faces' },
  { id: 'bejie_angry', shortcode: ':bejie_angry:', label: 'Angry', src: '/bejies/bejie_angry.png', pack: 'faces' },
  // Row 2
  { id: 'bejie_confused', shortcode: ':bejie_confused:', label: 'Confused', src: '/bejies/bejie_confused.png', pack: 'faces' },
  { id: 'bejie_shock', shortcode: ':bejie_shock:', label: 'Shock', src: '/bejies/bejie_shock.png', pack: 'faces' },
  { id: 'bejie_happy', shortcode: ':bejie_happy:', label: 'Happy', src: '/bejies/bejie_happy.png', pack: 'faces' },
  { id: 'bejie_sleepy', shortcode: ':bejie_sleepy:', label: 'Sleepy', src: '/bejies/bejie_sleepy.png', pack: 'faces' },
  { id: 'bejie_dizzy', shortcode: ':bejie_dizzy:', label: 'Dizzy', src: '/bejies/bejie_dizzy.png', pack: 'faces' },
  // Row 3
  { id: 'bejie_yell', shortcode: ':bejie_yell:', label: 'Yell', src: '/bejies/bejie_yell.png', pack: 'faces' },
  { id: 'bejie_meh', shortcode: ':bejie_meh:', label: 'Meh', src: '/bejies/bejie_meh.png', pack: 'faces' },
  { id: 'bejie_sparkle', shortcode: ':bejie_sparkle:', label: 'Sparkle', src: '/bejies/bejie_sparkle.png', pack: 'faces' },
  { id: 'bejie_think', shortcode: ':bejie_think:', label: 'Think', src: '/bejies/bejie_think.png', pack: 'faces' },
  { id: 'bejie_thumbsup', shortcode: ':bejie_thumbsup:', label: 'Thumbs up', src: '/bejies/bejie_thumbsup.png', pack: 'faces' },
  // Row 4
  { id: 'bejie_love', shortcode: ':bejie_love:', label: 'Love', src: '/bejies/bejie_love.png', pack: 'faces' },
  { id: 'bejie_nervous', shortcode: ':bejie_nervous:', label: 'Nervous', src: '/bejies/bejie_nervous.png', pack: 'faces' },
  { id: 'bejie_panic', shortcode: ':bejie_panic:', label: 'Panic', src: '/bejies/bejie_panic.png', pack: 'faces' },
  { id: 'bejie_smug', shortcode: ':bejie_smug:', label: 'Smug', src: '/bejies/bejie_smug.png', pack: 'faces' },
  { id: 'bejie_vibe', shortcode: ':bejie_vibe:', label: 'Vibe', src: '/bejies/bejie_vibe.png', pack: 'faces' },
  // Row 5
  { id: 'bejie_drool', shortcode: ':bejie_drool:', label: 'Drool', src: '/bejies/bejie_drool.png', pack: 'faces' },
  { id: 'bejie_peek', shortcode: ':bejie_peek:', label: 'Peek', src: '/bejies/bejie_peek.png', pack: 'faces' },
  { id: 'bejie_ko', shortcode: ':bejie_ko:', label: 'KO', src: '/bejies/bejie_ko.png', pack: 'faces' },
  { id: 'bejie_fire', shortcode: ':bejie_fire:', label: 'Fire', src: '/bejies/bejie_fire.png', pack: 'faces' },
  { id: 'bejie_smile', shortcode: ':bejie_smile:', label: 'Smile', src: '/bejies/bejie_smile.png', pack: 'faces' },
];

export const BEJIE_HANDS: BejieItem[] = [
  // Row 1
  { id: 'bejie_hand_up', shortcode: ':bejie_hand_up:', label: 'Thumbs up', src: '/bejies/bejie_hand_up.png', pack: 'hands' },
  { id: 'bejie_hand_down', shortcode: ':bejie_hand_down:', label: 'Thumbs down', src: '/bejies/bejie_hand_down.png', pack: 'hands' },
  { id: 'bejie_hand_peace', shortcode: ':bejie_hand_peace:', label: 'Peace', src: '/bejies/bejie_hand_peace.png', pack: 'hands' },
  { id: 'bejie_hand_rock', shortcode: ':bejie_hand_rock:', label: 'Rock on', src: '/bejies/bejie_hand_rock.png', pack: 'hands' },
  { id: 'bejie_hand_ok', shortcode: ':bejie_hand_ok:', label: 'OK', src: '/bejies/bejie_hand_ok.png', pack: 'hands' },
  // Row 2
  { id: 'bejie_hand_hi', shortcode: ':bejie_hand_hi:', label: 'Hi', src: '/bejies/bejie_hand_hi.png', pack: 'hands' },
  { id: 'bejie_hand_wave', shortcode: ':bejie_hand_wave:', label: 'Wave', src: '/bejies/bejie_hand_wave.png', pack: 'hands' },
  { id: 'bejie_hand_right', shortcode: ':bejie_hand_right:', label: 'Point right', src: '/bejies/bejie_hand_right.png', pack: 'hands' },
  { id: 'bejie_hand_left', shortcode: ':bejie_hand_left:', label: 'Point left', src: '/bejies/bejie_hand_left.png', pack: 'hands' },
  { id: 'bejie_hand_pointup', shortcode: ':bejie_hand_pointup:', label: 'Point up', src: '/bejies/bejie_hand_pointup.png', pack: 'hands' },
  // Row 3
  { id: 'bejie_hand_pointdown', shortcode: ':bejie_hand_pointdown:', label: 'Point down', src: '/bejies/bejie_hand_pointdown.png', pack: 'hands' },
  { id: 'bejie_hand_fist', shortcode: ':bejie_hand_fist:', label: 'Fist bump', src: '/bejies/bejie_hand_fist.png', pack: 'hands' },
  { id: 'bejie_hand_power', shortcode: ':bejie_hand_power:', label: 'Fist', src: '/bejies/bejie_hand_power.png', pack: 'hands' },
  { id: 'bejie_hand_fingerheart', shortcode: ':bejie_hand_fingerheart:', label: 'Finger heart', src: '/bejies/bejie_hand_fingerheart.png', pack: 'hands' },
  { id: 'bejie_hand_snap', shortcode: ':bejie_hand_snap:', label: 'Snap', src: '/bejies/bejie_hand_snap.png', pack: 'hands' },
  // Row 4
  { id: 'bejie_hand_palm', shortcode: ':bejie_hand_palm:', label: 'Open hand', src: '/bejies/bejie_hand_palm.png', pack: 'hands' },
  { id: 'bejie_hand_giveheart', shortcode: ':bejie_hand_giveheart:', label: 'Give heart', src: '/bejies/bejie_hand_giveheart.png', pack: 'hands' },
  { id: 'bejie_hand_holdheart', shortcode: ':bejie_hand_holdheart:', label: 'Hold heart', src: '/bejies/bejie_hand_holdheart.png', pack: 'hands' },
  { id: 'bejie_hand_star', shortcode: ':bejie_hand_star:', label: 'Star', src: '/bejies/bejie_hand_star.png', pack: 'hands' },
  { id: 'bejie_hand_crown', shortcode: ':bejie_hand_crown:', label: 'Crown', src: '/bejies/bejie_hand_crown.png', pack: 'hands' },
  // Row 5
  { id: 'bejie_hand_shaka', shortcode: ':bejie_hand_shaka:', label: 'Call me', src: '/bejies/bejie_hand_shaka.png', pack: 'hands' },
  { id: 'bejie_hand_crossed', shortcode: ':bejie_hand_crossed:', label: 'Crossed fingers', src: '/bejies/bejie_hand_crossed.png', pack: 'hands' },
  { id: 'bejie_hand_four', shortcode: ':bejie_hand_four:', label: 'Four', src: '/bejies/bejie_hand_four.png', pack: 'hands' },
  { id: 'bejie_hand_five', shortcode: ':bejie_hand_five:', label: 'High five', src: '/bejies/bejie_hand_five.png', pack: 'hands' },
  { id: 'bejie_hand_pat', shortcode: ':bejie_hand_pat:', label: 'Pat', src: '/bejies/bejie_hand_pat.png', pack: 'hands' },
];

export const BEJIE_ITEMS: BejieItem[] = [
  // Row 1
  { id: 'bejie_item_crown', shortcode: ':bejie_item_crown:', label: 'Crown', src: '/bejies/bejie_item_crown.png', pack: 'items' },
  { id: 'bejie_item_headphones', shortcode: ':bejie_item_headphones:', label: 'Headphones', src: '/bejies/bejie_item_headphones.png', pack: 'items' },
  { id: 'bejie_item_shades', shortcode: ':bejie_item_shades:', label: 'Sunglasses', src: '/bejies/bejie_item_shades.png', pack: 'items' },
  { id: 'bejie_item_bowtie', shortcode: ':bejie_item_bowtie:', label: 'Bow tie', src: '/bejies/bejie_item_bowtie.png', pack: 'items' },
  { id: 'bejie_item_ribbon', shortcode: ':bejie_item_ribbon:', label: 'Ribbon', src: '/bejies/bejie_item_ribbon.png', pack: 'items' },
  // Row 2
  { id: 'bejie_item_scarf', shortcode: ':bejie_item_scarf:', label: 'Scarf', src: '/bejies/bejie_item_scarf.png', pack: 'items' },
  { id: 'bejie_item_hoodie', shortcode: ':bejie_item_hoodie:', label: 'Hoodie', src: '/bejies/bejie_item_hoodie.png', pack: 'items' },
  { id: 'bejie_item_cap', shortcode: ':bejie_item_cap:', label: 'Cap', src: '/bejies/bejie_item_cap.png', pack: 'items' },
  { id: 'bejie_item_beanie', shortcode: ':bejie_item_beanie:', label: 'Beanie', src: '/bejies/bejie_item_beanie.png', pack: 'items' },
  { id: 'bejie_item_backpack', shortcode: ':bejie_item_backpack:', label: 'Backpack', src: '/bejies/bejie_item_backpack.png', pack: 'items' },
  // Row 3
  { id: 'bejie_item_mug', shortcode: ':bejie_item_mug:', label: 'Mug', src: '/bejies/bejie_item_mug.png', pack: 'items' },
  { id: 'bejie_item_drink', shortcode: ':bejie_item_drink:', label: 'Drink', src: '/bejies/bejie_item_drink.png', pack: 'items' },
  { id: 'bejie_item_phone', shortcode: ':bejie_item_phone:', label: 'Phone case', src: '/bejies/bejie_item_phone.png', pack: 'items' },
  { id: 'bejie_item_watch', shortcode: ':bejie_item_watch:', label: 'Watch', src: '/bejies/bejie_item_watch.png', pack: 'items' },
  { id: 'bejie_item_ring', shortcode: ':bejie_item_ring:', label: 'Ring', src: '/bejies/bejie_item_ring.png', pack: 'items' },
  // Row 4
  { id: 'bejie_item_glasses', shortcode: ':bejie_item_glasses:', label: 'Glasses', src: '/bejies/bejie_item_glasses.png', pack: 'items' },
  { id: 'bejie_item_belt', shortcode: ':bejie_item_belt:', label: 'Belt', src: '/bejies/bejie_item_belt.png', pack: 'items' },
  { id: 'bejie_item_necklace', shortcode: ':bejie_item_necklace:', label: 'Necklace', src: '/bejies/bejie_item_necklace.png', pack: 'items' },
  { id: 'bejie_item_earrings', shortcode: ':bejie_item_earrings:', label: 'Earrings', src: '/bejies/bejie_item_earrings.png', pack: 'items' },
  { id: 'bejie_item_hairclip', shortcode: ':bejie_item_hairclip:', label: 'Hair clip', src: '/bejies/bejie_item_hairclip.png', pack: 'items' },
  // Row 5
  { id: 'bejie_item_choker', shortcode: ':bejie_item_choker:', label: 'Choker', src: '/bejies/bejie_item_choker.png', pack: 'items' },
  { id: 'bejie_item_bracelet', shortcode: ':bejie_item_bracelet:', label: 'Bracelet', src: '/bejies/bejie_item_bracelet.png', pack: 'items' },
  { id: 'bejie_item_keychain', shortcode: ':bejie_item_keychain:', label: 'Keychain', src: '/bejies/bejie_item_keychain.png', pack: 'items' },
  { id: 'bejie_item_tote', shortcode: ':bejie_item_tote:', label: 'Tote bag', src: '/bejies/bejie_item_tote.png', pack: 'items' },
  { id: 'bejie_item_strawberry', shortcode: ':bejie_item_strawberry:', label: 'Strawberry', src: '/bejies/bejie_item_strawberry.png', pack: 'items' },
];

export const BEJIES: BejieItem[] = [...BEJIE_FACES, ...BEJIE_HANDS, ...BEJIE_ITEMS];

export const BEJIE_MAP: Record<string, BejieItem> = Object.fromEntries(
  BEJIES.map((b) => [b.id, b])
);

const SHORTCODE_REGEX = /:(bejie_[a-z_]+):/g;

export type BejieSegment =
  | { type: 'text'; value: string }
  | { type: 'bejie'; bejie: BejieItem };

export function parseCommentWithBejies(text: string): BejieSegment[] {
  if (!text) return [];
  const segments: BejieSegment[] = [];
  let lastIndex = 0;

  SHORTCODE_REGEX.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = SHORTCODE_REGEX.exec(text)) !== null) {
    const id = match[1];
    const bejie = BEJIE_MAP[id];
    if (!bejie) continue;

    if (match.index > lastIndex) {
      segments.push({ type: 'text', value: text.slice(lastIndex, match.index) });
    }
    segments.push({ type: 'bejie', bejie });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({ type: 'text', value: text.slice(lastIndex) });
  }

  return segments;
}

export function hasBejies(text: string): boolean {
  if (!text || !text.includes(':bejie_')) return false;
  return parseCommentWithBejies(text).some((s) => s.type === 'bejie');
}

export function isBejieOnlyComment(segments: BejieSegment[]): {
  bejieOnly: boolean;
  count: number;
} {
  let count = 0;
  for (const s of segments) {
    if (s.type === 'bejie') {
      count += 1;
    } else if (s.value.trim().length > 0) {
      return { bejieOnly: false, count: 0 };
    }
  }
  return { bejieOnly: count > 0, count };
}
