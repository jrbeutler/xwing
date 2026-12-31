// How each portrait's pilot looks from head to toe, so the 3D body matches the face: read off assets/portraits (seeds 1 to 64).
const SKIN = '7456405d3e318c72605e2f1f855f4582604b4222198f715f87604a50362a6c493257312146291e6435235a3728a27b629164494d2c1f754e39593424896a549973574728184c3125402114a2785b683d2b452414805c429b664a9b71565c301c96684a4b2c1c5735249e765f6f4a345e39287e5d45986e58a8856f5d402f976f564b2a1c9b7054492c1e7a594297674c9174605d382b4f2f218f5e419a6e55986e56ab856e86614797725c583422452113a57f5f835a434b2f23996f56664734';
const SUIT = 'gwngownownwgngoownngowwooognggwwwgnoonnwnwwowwgooowwnowwwgngowgo', SUITS: Record<string, number> = { o: 0xc8602a, n: 0x2b3a66, g: 0x5c6440, w: 0x8b939c };
export const skinOf = (seed: number) => parseInt(SKIN.slice((seed - 1) * 6, seed * 6), 16);
export const suitOf = (seed: number) => SUITS[SUIT[seed - 1]] ?? SUITS.n;
