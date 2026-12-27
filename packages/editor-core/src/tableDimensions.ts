export function tableDimensions(rows: unknown = 3, cols: unknown = 3) {
  const parse = (value: unknown, label: string, max: number) => {
    const text = String(value).trim();
    const number = Number(text);
    if (!/^\d+$/.test(text) || !Number.isSafeInteger(number) || number < 1 || number > max) throw new Error(`${label}请输入 1～${max} 的整数`);
    return number;
  };
  return { rows: parse(rows, '行数', 50), cols: parse(cols, '列数', 20) };
}
