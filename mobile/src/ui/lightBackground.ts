export type LightBackground = 'current' | 'mist' | 'paper' | 'yuque';
export const lightBackgroundLabels: Partial<Record<LightBackground,string>> = { yuque:'浮光蓝' };
export const normalizeLightBackground = (_value: unknown): LightBackground => 'yuque';
// Only light-side UI constants are mapped; saved cover/avatar colors are untouched.
const paper: Record<string, string> = {
  '#f3f3f4': '#f4f3ee', '#bcbec3': '#c4ccbf', '#dedee1': '#e9e6de',
  'rgba(250,250,248,.97)': 'rgba(250,250,248,.93)',
  'rgba(250,250,248,.82)': 'rgba(250,250,248,.82)',
  '#ededee': '#edf0e8', '#50535a': '#637560', '#e8e8e9': '#e6ebe2', '#45484d': '#3f5a40',
};
const mist: Record<string, string> = {
  '#f7f6f2': '#f9f9fa', '#e9e6de': '#ebecef', '#e9e8e3': '#eef0f2',
  '#f4f3ee': '#f2f3f5', '#f3f3f4': '#f2f3f5', '#dedee1': '#ebecef', '#bcbec3': '#c8ccd3', '#c4ccbf': '#c8ccd3',
  '#efefe9': '#f0f1f3', '#7d8077': '#7a7d84',
  'rgba(247,246,242,.92)': 'rgba(249,249,250,.92)',
  'rgba(250,250,248,.97)': 'rgba(255,255,255,.94)', 'rgba(250,250,248,.93)': 'rgba(255,255,255,.94)',
  'rgba(250,250,248,.84)': 'rgba(251,251,252,.86)', 'rgba(250,250,248,.82)': 'rgba(251,251,252,.86)',
  'rgba(252,252,250,.9)': 'rgba(252,252,253,.9)', 'rgba(252,252,250,.92)': 'rgba(252,252,253,.92)',
  'rgba(250,249,245,.94)': 'rgba(251,251,252,.94)', '#dedcd3d1': 'rgba(225,228,233,.9)',
  '#fbfaf6': '#fbfbfc', 'rgba(247,246,242,.3)': 'rgba(249,249,250,.3)',
  '#f0ece4': '#f2f3f5', '#efeee8': '#eceef1', '#e6e4dc': '#e3e6ea', '#ecebe4': '#e8eaee', '#dddbd2': '#d9dce1', '#d8d6cd': '#d5d9df',
};
function key(value: string) { return value.toLowerCase().replace(/\s/g, '').replace(/,0\./g, ',.'); }
const paperMap = Object.fromEntries(Object.entries(paper).map(([k,v]) => [key(k),v]));
const mistMap = Object.fromEntries(Object.entries({ ...paper, ...mist }).map(([k,v]) => [key(k),v]));
export function lightColor(value: string, variant: LightBackground) {
  if (variant === 'yuque') return yuqueMap[key(value)] ?? value;
  return variant === 'current' ? value : (variant === 'mist' ? mistMap : paperMap)[key(value)] ?? value;
}

export function lightArticleCSS(variant: LightBackground, dark: boolean) {
  if (dark || variant === 'current') return '';
  if (variant === 'yuque') return `body #root { color:#454541; } body .article-meta {border-bottom-color:#ececea;} body .tiptap blockquote {background:#f4f4f2;color:#585a5a;border-left-color:#127ee2;}`;
  return `body #root { color: #252923; } body .article-meta { border-bottom-color: ${variant === 'mist' ? '#ebecef' : '#e9e6de'}; } body .tiptap blockquote { background: ${variant === 'mist' ? '#f2f3f5' : '#f0ece4'}; color: #5e5249; border-left-color: #b76f4c; }`;
}

const yuqueMap: Record<string,string> = {
 '#f7f6f2':'#f7f8f8','#e9e6de':'#ececea','#e9e8e3':'#eef0ef','#f4f3ee':'#f4f4f2','#f3f3f4':'#f4f4f2','#dedee1':'#ececea','#bcbec3':'#127ee2','#c4ccbf':'#127ee2','#f0ece4':'#f4f4f2','#efefe9':'#f0f1f1','#fbfaf6':'#fafafc','#fafaf8':'#ffffff','#2f3134':'#127ee2','#e6ece2':'#127ee2','#4e674d':'#ffffff','#ededee':'#eaf4ff','#e8e8e9':'#eaf4ff','#45484d':'#127ee2','#50535a':'#127ee2','#637560':'#127ee2','#687a64':'#127ee2','#dfe6da':'#eaf4ff',
 'rgba(250,250,248,.97)':'rgba(255,255,255,.95)','rgba(250,250,248,.93)':'rgba(255,255,255,.95)','rgba(247,246,242,.92)':'rgba(247,248,248,.92)','rgba(247,246,242,.3)':'rgba(247,248,248,.3)',
};

export function darkColor(light: string, night: string) {
  const role = key(light);
  if (['#2f3134','#e6ece2','#687a64'].includes(role)) return '#69b6ff';
  if (['#ededee','#e8e8e9','#dfe6da'].includes(role)) return 'rgba(18,126,226,.16)';
  if (['#637560','#50535a','#45484d'].includes(role)) return '#89c6ff';
  return night;
}
