import { Button, Empty } from './components';

export function MemoEmpty({ filtered, mode, onReset }: { filtered: boolean; mode: number; onReset(): void }) {
  if (filtered)
    return (
      <Empty
        scene="search"
        title="没有符合筛选的小记"
        detail="试试其他日期、标签或搜索词。"
        action={<Button onPress={onReset}>清除筛选</Button>}
      />
    );
  if (mode === 2)
    return <Empty scene="folder" title="暂无已归档小记" detail="归档后的小记会显示在这里。" />;
  if (mode === 1)
    return <Empty scene="memo" title="暂无未完成待办" detail="含未勾选待办的小记会显示在这里。" />;
  return <Empty scene="memo" title="暂无小记" detail="记下此刻的想法，让灵感有处安放。" />;
}
