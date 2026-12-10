# nds-mcp Build SOP (Internal / Minimal)

内部文档：仅供维护者/agent 用于构建与验证数据库；不是 MCP 客户端的“用户手册”。  
仅保留 agent/运维必需步骤。  
目标产物：`~/.nds-mcp/{nds.sqlite,jendl5.sqlite,exfor.sqlite,ddep.sqlite}`（`CODATA` 已并入主库）。

发布前硬性要求：每个已接入的可选数据库都必须先本地构造出对应 sqlite 并通过校验，再上传 Release 资产。

## 1) Preconditions

```bash
node -v && pnpm -v && python3 -V && sqlite3 --version
python3 -m pip install --user x4i3
```

## 2) Build Commands

```bash
cd /Users/fkg/Coding/Agents/nds-mcp
```

主库全量构建需要原始数据目录。保留原有四个 `.mas20` 文件，另外放入下方四个 `.mas26` 文件即可生成双版本主库。

```bash
pnpm run ingest --data-dir /path/to/raw --output /path/to/new/nds.sqlite
```

从上游 v0.2.0 主库构建双版本主库时，可复用已有的 2020 评估和其他数据表。上游压缩包的 SHA-256 为 `746879916f24c062472dfb40c3b54e74c4ef2db1c0d73c5263791aa151cee143`。

```bash
mkdir -p raw/ame2026
gh release download v0.2.0 -R fkguo/nds-mcp -p nds.sqlite.gz -D raw
gzip -dc raw/nds.sqlite.gz > raw/nds-upstream-v0.2.0.sqlite
for file in mass.mas26 rct1.mas26 rct2.mas26 nubase.mas26; do
  curl -fSL "https://amdc.impcas.ac.cn/masstables/Ame2026/$file" -o "raw/ame2026/$file" || exit 1
done
pnpm run ingest --base-db raw/nds-upstream-v0.2.0.sqlite \
  --data-dir raw/ame2026 --output raw/nds-2026.sqlite
NDS_DB_PATH="$PWD/raw/nds-2026.sqlite" scripts/check-db.sh --only main
```

主库里的 `nds_meta` 记录四个 2026 文件的 SHA-256。`--base-db` 走 SQLite 快照，输出路径需与基准库分开。用 `NDS_DB_PATH` 指向通过验证的双版本数据库即可试用。供自动下载的上游 Release 可以将它打包为 `nds.sqlite.gz`。已有的本地缓存继续按其中的活动版本查询。

仅更新主库内的 CODATA 常数（可选）：

```bash
pnpm run ingest:codata -- --output ~/.nds-mcp/nds.sqlite
```

JENDL-5 衰变库（`jendl5.sqlite`）：

```bash
scripts/download-jendl5-dec.sh ~/.nds-mcp/raw/jendl5-dec_upd5.tar.gz
pnpm run ingest:jendl5-dec -- --source ~/.nds-mcp/raw/jendl5-dec_upd5.tar.gz --output ~/.nds-mcp/jendl5.sqlite
```

JENDL-5 中子 XS（`jendl5.sqlite`，300K pointwise）：

```bash
scripts/download-jendl5-xs.sh ~/.nds-mcp/raw/jendl5-n-300K.tar.gz
pnpm run ingest:jendl5-xs -- --source ~/.nds-mcp/raw/jendl5-n-300K.tar.gz --output ~/.nds-mcp/jendl5.sqlite
```

说明：`--jendl5-xs` 支持以下输入形态（推荐优先官方 `jendl5-n-300K.tar.gz`）：
- tar/tgz（可包含 `.dat.gz` / `.dat` / `.endf` / `.txt` 或 json/jsonl）
- 已解压目录（递归扫描同类文件）
- 单个 ENDF 文本文件（含 `.gz`）

EXFOR 全量构建（推荐）：

```bash
python3 scripts/build-exfor-from-x4i3.py --output ~/.nds-mcp/exfor.sqlite
```

EXFOR 快速构建（调试）：

```bash
python3 scripts/build-exfor-from-x4i3.py --limit 120000 --output ~/.nds-mcp/exfor.sqlite
```

已是标准化 EXFOR SQLite 时直接导入：

```bash
pnpm run ingest:exfor -- --source /path/to/exfor.sqlite --output ~/.nds-mcp/exfor.sqlite
```

DDEP 构建（当前支持 JSONL 或标准化 sqlite 导入）：

```bash
pnpm run ingest:ddep -- --source /path/to/ddep.jsonl --ddep-release 2026-01 --output ~/.nds-mcp/ddep.sqlite
```

## 3) Verification

```bash
cd /Users/fkg/Coding/Agents/nds-mcp
scripts/check-db.sh
```

可选：MCP 查询烟测：

```bash
pnpm exec tsx - <<'TS'
import { queryRadiationSpectrum } from './src/db/jendl5RadiationSpec.ts';
import { searchExfor } from './src/db/exfor.ts';
const jdb = `${process.env.HOME}/.nds-mcp/jendl5.sqlite`;
const edb = `${process.env.HOME}/.nds-mcp/exfor.sqlite`;
const rad = await queryRadiationSpectrum(jdb, { Z: 27, A: 60, state: 0, type: 'gamma', min_intensity: 0.01 });
const exf = await searchExfor(edb, { Z: 13, A: 27, state: 0, projectile: 'n', quantity: 'SIG', limit: 3 });
console.log({ radiation_found: !!rad, exfor_hits: exf.length });
TS
```

## 4) Baseline (2026-02-28 full EXFOR)

- `candidate_rows=683261`
- `exfor_entries=110020`
- `exfor_points=7096882`
- projectile: `n,p,a,d,g,h`

## 5) Fast Recovery

- `x4sqlite` 链接失效：用 `x4i3` 路径（上面 EXFOR 全量构建命令）。
- `x4i3` 异常：`python3 -m pip install --upgrade --user x4i3`。
- 重建：`rm -f ~/.nds-mcp/{jendl5.sqlite,exfor.sqlite}` 后重跑。

## 6) Release Upload（可选 DB）

先构建 sqlite 再 release（不可跳过）：
发布资产统一使用单一压缩格式：`*.sqlite.gz`（由上传脚本自动压缩）。

```bash
# 全量可选 DB 校验
scripts/check-db.sh

# 仅发布 jendl5.sqlite 时，使用 scoped 校验
scripts/check-db.sh --only main,jendl5

scripts/release-phase2-dbs.sh --tag <tag> --repo fkguo/nds-mcp \
  --jendl5 ~/.nds-mcp/jendl5.sqlite \
  --exfor ~/.nds-mcp/exfor.sqlite \
  --ddep ~/.nds-mcp/ddep.sqlite
```

如仅发布 `jendl5.sqlite`，仅传 `--jendl5` 即可；但上传前必须保证本地 `jendl5_xs_meta` / `jendl5_xs_points` / `jendl5_xs_interp` 非空。
