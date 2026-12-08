// Chat UI Enhance が Orca 本体に当てた変更を安全に元に戻すスクリプト
//   node scripts/restore-orca.mjs
//   node scripts/restore-orca.mjs --orca-dir "C:\path\to\orca"
import path from 'node:path'
import { orcaDir, restoreOrca } from '../main.mjs'

const args = process.argv.slice(2)
let targetDir = orcaDir()
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--orca-dir' && args[i + 1]) {
    targetDir = path.resolve(args[++i])
  }
}

const status = restoreOrca(targetDir)
if (status === 'restored') {
  console.log(`restored: ${targetDir}`)
  console.log('プラグインを無効化・削除してから Orca を再起動してください。')
} else if (status === 'already-clean') {
  console.log(`already-clean: ${targetDir}`)
} else {
  console.error(`failed (${status}): ${targetDir}`)
  console.error('Orca を再インストールするか更新すると初期状態に戻ります。')
  process.exit(1)
}
