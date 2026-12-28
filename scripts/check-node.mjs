// Compatible with Node 14+ so developers on old default shells get a clear message
const current = process.versions.node;
const parts = current.split('.').map((n) => parseInt(n, 10));
const major = parts[0] || 0;
const minor = parts[1] || 0;
const patch = parts[2] || 0;

const isSupported =
  (major === 22 && (minor > 22 || (minor === 22 && patch >= 3))) ||
  (major === 24 && minor >= 15) ||
  major >= 26;

if (!isSupported) {
  console.error('\n======================================================================');
  console.error('  Unsupported Node.js version detected: v' + current);
  console.error('  Angular 22 requires Node.js ^22.22.3, ^24.15.0, or >=26.0.0.');
  console.error('');
  console.error('  Fix this in your terminal by running:');
  console.error('    nvm install 22.22.3 && nvm alias default 22.22.3 && nvm use 22.22.3');
  console.error('======================================================================\n');
  process.exit(1);
}
