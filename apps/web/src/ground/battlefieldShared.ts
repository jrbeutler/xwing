/** The scans and pieces that every detailed battlefield uses. */
export const SHARED = import.meta.glob<string>('../assets/battlefield/*.*', { eager: true, query: '?url', import: 'default' });
