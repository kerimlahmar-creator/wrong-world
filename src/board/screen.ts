/** What kind of screen this is. The styles ask the same questions. */
const matches = (query: string) => matchMedia(query).matches

/** The student wants fewer things to move. */
export const calm = () => matches('(prefers-reduced-motion: reduce)')
/** Two things no longer fit next to each other. */
export const narrow = () => matches('(max-width: 780px)')
