export const codeThemes = [
  { id: 'github-light', name: 'GitHub Light', mode: 'light' },
  { id: 'atom-one-light', name: 'Atom One Light', mode: 'light' },
  { id: 'github-dark', name: 'GitHub Dark', mode: 'dark' },
  { id: 'monokai', name: 'Monokai', mode: 'dark' },
  { id: 'atom-one-dark', name: 'Atom One Dark', mode: 'dark' },
] as const
export function resolveCodeTheme(value: unknown) {
  // Read old documents without rewriting their saved attributes on open.
  const id = value === 'dark' ? 'github-dark' : value
  return codeThemes.find(theme => theme.id === id) ?? codeThemes[0]
}
