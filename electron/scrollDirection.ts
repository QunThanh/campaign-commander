/** Whether a Mac scrolls a page along with the fingers, by its setting read as text. It is empty until the player has changed it once, and then it does. */
export const isNatural = (setting: string): boolean => setting !== '0';
