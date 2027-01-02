/** The pictures of the scanned boulders, for the places that have any. */
export const ROCKS = import.meta.glob<string>('../assets/battlefield/rocks/*', { eager: true, query: '?url', import: 'default' });
