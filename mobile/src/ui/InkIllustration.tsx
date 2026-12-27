import { SvgXml } from 'react-native-svg';
import scenes from './ink-scenes.json';
import { useTheme } from './theme';

export type IllustrationScene = Exclude<keyof typeof scenes, 'inbox'>;

export function InkIllustration({ scene }: { scene: IllustrationScene }) {
  const c = useTheme();
  const width = scene === 'memo' ? 183 : scene === 'ai' ? 162 : 148;
  return (
    <SvgXml
      xml={scenes[scene].replaceAll('var(--ink-paper)', c.background).replaceAll('currentColor', c.text)}
      width={width}
      height={(width * 150) / 240}
    />
  );
}
