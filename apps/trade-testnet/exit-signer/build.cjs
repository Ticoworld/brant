const fs = require('node:fs');
const {createHash} = require('node:crypto');
const path = require('node:path');
const {webpack} = require('next/dist/compiled/webpack/webpack');
const out = path.resolve(process.argv[2] || path.join(__dirname, '../exit-signer-dist'));
const joyId = process.argv.includes('--isolated-joyid-connection');
const publication = process.argv.includes('--pudge-publication');
const rejection = process.argv.includes('--pudge-joyid-rejection');
const entry = rejection ? 'pudge-joyid-rejection' : publication ? 'pudge-publication' : joyId ? 'joyid-connection' : 'browser';
webpack({
  mode: 'production',
  context: path.join(__dirname, '..'),
  entry: path.join(__dirname, entry + '.ts'),
  output: {path: out, filename: 'signer.js'},
  module: {rules: [{test: /\.ts$/, use: path.join(__dirname, 'transpile.cjs')}]},
  plugins: [new webpack.DefinePlugin(Object.fromEntries([
    'GENESIS', 'OMNILOCK_CODE_HASH', 'OMNILOCK_CODE_TX', 'OMNILOCK_CODE_INDEX', 'SECP_TX', 'SECP_INDEX', 'INITIALIZATION_TX', 'RPC_URL',
  ].map(name => [`process.env.NEXT_PUBLIC_BRANT_ISOLATED_${name}`, JSON.stringify(process.env[`NEXT_PUBLIC_BRANT_ISOLATED_${name}`] || '')])))],
  optimization: {minimize: false},
}, (error, stats) => {
  if (error || stats.hasErrors()) {
    console.error(error || stats.toString({all: false, errors: true}));
    process.exitCode = 1;
    return;
  }
  const html = fs.readFileSync(path.join(__dirname, rejection ? 'pudge-joyid-rejection.html' : publication ? 'pudge-publication.html' : joyId ? 'joyid-connection.html' : 'index.html'), 'utf8');
  const isolated = process.argv.includes('--isolated-omnilock');
  fs.writeFileSync(path.join(out, 'index.html'), isolated
    ? html.replace('connect-src https://testnet.ckb.dev', 'connect-src http://127.0.0.1:19234')
    : html);
  const hashes = ['index.html', 'signer.js'].map(file =>
    createHash('sha256').update(fs.readFileSync(path.join(out, file))).digest('hex') + '  ' + file);
  fs.writeFileSync(path.join(out, 'SHA256SUMS'), hashes.join('\n') + '\n');
  console.log(out);
});
