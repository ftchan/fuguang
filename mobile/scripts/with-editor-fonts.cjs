const { withDangerousMod } = require('expo/config-plugins');
const { mkdir, copyFile } = require('node:fs/promises');
const path = require('node:path');
const source = path.resolve(__dirname, '../../packages/design-tokens/src/fonts/plans');
const files = require('node:fs').readdirSync(source).filter(name => /\.(ttf|otf)$/.test(name));
async function prepare(root) {
  const dest = path.join(root, 'android/app/src/main/assets/fonts');
  await mkdir(dest, { recursive: true });
  for (const file of files) {
    await copyFile(path.join(source, file), path.join(dest, file));
  }
}
module.exports = (config) =>
  withDangerousMod(config, [
    'android',
    async (mod) => {
      await prepare(mod.modRequest.projectRoot);
      return mod;
    },
  ]);
module.exports.prepare = prepare;

module.exports.files = files;
