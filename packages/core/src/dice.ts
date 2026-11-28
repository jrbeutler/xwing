import { nextInt } from './rng';

/** Roll `n` dice whose faces are listed in `faces` (each entry equally likely), using the state's RNG. */
export function roll<F>(s: { rng: number }, faces: readonly F[], n: number): F[] {
  return Array.from({ length: n }, () => faces[nextInt(s, faces.length)]);
}

/** The share of a die's faces that satisfy `pred`. */
export const faceChance = <F>(faces: readonly F[], pred: (f: F) => boolean) => faces.filter(pred).length / faces.length;
