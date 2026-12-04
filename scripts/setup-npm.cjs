// Isolated, reproducible npm 12.2.1 with official security patch releases substituted.
// Never modifies the user's/global npm. No package lifecycle scripts are run.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const archives = [
  ['npm', '12.2.1', 'bKCmFRVT/BB+YPEYbZwQ1XUI3N5t4xKSpU1MxOjo7z3iWzKBJ0ZXRC1xFdEN+TC7N5TdywaBzf2dMXGJq/e2PQ=='],
  ['undici', '6.29.1', 'EvRlUt/QqAEvXdQeRMYUfwOQsfzpDztykrG2owGEE/rBOBoYv9uF39ZzsNDh4lTFHhTr2XOZjKkYgueD12ZmGA=='],
  ['ip-address', '10.7.4', 'DWBMKyeM25D70nrIiTkgQth59/G+naKOTep6huF9j+GmeK3DMD60Zvxg5d5qQnz+38AHgou6ean2LECX+lrKDg=='],
  ['glob', '14.0.7', 'ob8P0VbyEjcLG2ycNYmzYhZj65kkcN5b7tt5moGhTq3rkXtuU8MB+i0GIzPtLnSHVF2DkK4M+nQRojDvsOGVJw=='],
  ['path-scurry', '3.0.3', 'Ie3c3F+7WJOUCr0r8V8uEunY5Sj4PGFDoBZvFw7JmHJs/+H5GZK+GsIM8tHMcZy7c27Zj+U1NOcVzqlC7tBJpg=='],
  ['minimatch', '11.0.10', 'L3/cjhQ5E6lft0VCp/2mO3Ic74RnutKy3rz7iGwp/6w1hKcO262g2rbfacFyw6eBig5OdI0nu5PpuA0/WQs9Tw=='],
  ['@isaacs/nonrecursive-glob-match', '1.1.0', 'GPm/Dbvk5RLmhRnxXIa7nTpK0xtl4E0wj0MslsuNiJ1FIROU+2+9lgUC/dgF7Ey4QCWhfEsgxilMRMCdHPfDfw=='],
  ['tar', '7.5.24', 'to/OxuCk5DeVONcjjODT7aeoRq5NIPPlfPc0tNML+wLlnf6u5BcJz97Uukv3pT3jzorkFhUevylkAiBr+ZmV2w==']
];
async function setup(parent) {
  assert.ok(fs.statSync(parent).isDirectory());
  const directory = fs.mkdtempSync(path.join(path.resolve(parent), 'mms-npm-'));
  for (const [name, version, hash] of archives) {
    const baseName = name.includes('/') ? name.split('/')[1] : name;
    const safeName = name.replaceAll('/', '__');
    const response = await fetch(`https://registry.npmjs.org/${name}/-/${baseName}-${version}.tgz`, { redirect: 'error', signal: AbortSignal.timeout(60000) });
    assert.ok(response.ok, `${name} download failed`);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.ok(bytes.length < 16000000, 'Unexpected archive size');
    assert.equal(crypto.createHash('sha512').update(bytes).digest('base64'), hash, `${name} integrity failed`);
    const archive = path.join(directory, `${safeName}.tgz`), unpack = path.join(directory, safeName);
    fs.writeFileSync(archive, bytes, { flag: 'wx' });
    fs.mkdirSync(unpack);
    execFileSync('tar', ['-xzf', archive, '-C', unpack], { stdio: 'pipe' });
    const manifest = JSON.parse(fs.readFileSync(path.join(unpack, 'package/package.json'), 'utf8'));
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, version);
  }
  const root = path.join(directory, 'npm/package');
  for (const [name] of archives.slice(1)) {
    const safeName = name.replaceAll('/', '__');
    const target = path.join(root, 'node_modules', ...name.split('/'));
    // Keep original packages outside the runnable tree for traceability.
    if (fs.existsSync(target)) {
      fs.renameSync(target, path.join(directory, `original-${safeName}`));
    } else {
      fs.mkdirSync(path.dirname(target), { recursive: true });
    }
    fs.renameSync(path.join(directory, safeName, 'package'), target);
  }
  const cli = path.join(root, 'bin/npm-cli.js');
  assert.equal(execFileSync(process.execPath, [cli, '--version'], { encoding: 'utf8' }).trim(), '12.2.1');
  const modules = [];
  function inventory(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!item.isDirectory()) continue;
      const entry = path.join(dir, item.name);
      if (item.name.startsWith('@')) { inventory(entry); continue; }
      const manifest = JSON.parse(fs.readFileSync(path.join(entry, 'package.json'), 'utf8'));
      modules.push({ name: manifest.name, version: manifest.version, path: path.relative(root, entry).replaceAll('\\', '/') });
      if (fs.existsSync(path.join(entry, 'node_modules'))) inventory(path.join(entry, 'node_modules'));
    }
  }
  inventory(path.join(root, 'node_modules'));
  fs.writeFileSync(path.join(directory, 'inventory.json'), JSON.stringify({ base: 'npm@12.2.1', patches: archives.slice(1), modules }, null, 2));
  if (process.env.GITHUB_PATH) {
    assert.equal(process.platform, 'linux');
    const bin = path.join(directory, 'bin'); fs.mkdirSync(bin);
    fs.chmodSync(cli, 0o755);
    fs.symlinkSync(cli, path.join(bin, 'npm'));
    fs.appendFileSync(process.env.GITHUB_PATH, bin + '\n');
    fs.appendFileSync(process.env.GITHUB_ENV, `MMS_NPM_ROOT=${root}\nAUDIT_NPM_CLI=${cli}\n`);
  }
  console.log(JSON.stringify({ npmRoot: root, npmCli: cli, inventory: path.join(directory, 'inventory.json') }));
}
if (require.main === module) setup(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { archives };
