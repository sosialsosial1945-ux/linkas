#!/usr/bin/env bash
# Backup harian terenkripsi PostgreSQL -> Cloudflare R2 (docs/09 bagian 1.4).
# Wajib dijalankan via cron 01:00 WIB dengan file env chmod 600.
#
# Retensi: 30 arsip harian + 12 arsip bulanan (salinan tanggal 1 WIB).
# Bukti jalan: epoch sukses terakhir ditulis ke BACKUP_STATE_FILE, lalu dibaca
# aplikasi menjadi metrik linkkas_backup_last_success_timestamp_seconds
# (src/lib/observability/backup-status.ts) untuk alert > 26 jam.
#
# Runbook restore: docs/07-security-testing-ops.md bagian 9.5.
set -euo pipefail
umask 077

: "${DATABASE_URL:?DATABASE_URL wajib diisi}"
: "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE wajib diisi}"
: "${BACKUP_BUCKET:?BACKUP_BUCKET wajib diisi}"
: "${STORAGE_ENDPOINT:?STORAGE_ENDPOINT wajib diisi}"
: "${STORAGE_ACCESS_KEY_ID:?STORAGE_ACCESS_KEY_ID wajib diisi}"
: "${STORAGE_SECRET_ACCESS_KEY:?STORAGE_SECRET_ACCESS_KEY wajib diisi}"

BACKUP_STATE_FILE="${BACKUP_STATE_FILE:-/var/lib/linkkas/backup-last-success}"
DAILY_KEEP="${BACKUP_DAILY_KEEP:-30}"
MONTHLY_KEEP="${BACKUP_MONTHLY_KEEP:-12}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
# Tanggal WIB menentukan apakah hari ini salinan bulanan dibuat.
DAY_OF_MONTH_WIB="$(TZ=Asia/Jakarta date +%d)"
WORK_DIR="$(mktemp -d)"
ARCHIVE_NAME="linkkas-${TIMESTAMP}.sql.gz.enc"
ENC_FILE="${WORK_DIR}/${ARCHIVE_NAME}"

cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

export AWS_ACCESS_KEY_ID="${STORAGE_ACCESS_KEY_ID}"
export AWS_SECRET_ACCESS_KEY="${STORAGE_SECRET_ACCESS_KEY}"
export AWS_DEFAULT_REGION="auto"

s3() {
  aws s3 "$@" --endpoint-url "${STORAGE_ENDPOINT}" --no-progress
}

# Dump -> gzip -> enkripsi AES-256-CBC PBKDF2 langsung di pipeline (tanpa plaintext di disk).
# pipefail memastikan kegagalan pg_dump tidak lolos sebagai "sukses".
pg_dump "${DATABASE_URL}" --no-owner --no-acl \
  | gzip -9 \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 \
      -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
      -out "${ENC_FILE}"

# Arsip kosong hampir pasti tanda dump gagal di tengah jalan.
ARCHIVE_BYTES="$(wc -c < "${ENC_FILE}" | tr -d ' ')"
if [ "${ARCHIVE_BYTES}" -lt 1024 ]; then
  echo "Backup dibatalkan: arsip hanya ${ARCHIVE_BYTES} byte, kemungkinan dump gagal." >&2
  exit 1
fi

s3 cp "${ENC_FILE}" "s3://${BACKUP_BUCKET}/daily/${ARCHIVE_NAME}"

# Salinan bulanan diambil dari arsip hari pertama tiap bulan (WIB).
if [ "${DAY_OF_MONTH_WIB}" = "01" ]; then
  s3 cp "s3://${BACKUP_BUCKET}/daily/${ARCHIVE_NAME}" \
        "s3://${BACKUP_BUCKET}/monthly/${ARCHIVE_NAME}"
fi

# --- Retensi ---------------------------------------------------------------
# Nama file berpola linkkas-YYYYMMDDTHHMMSSZ, jadi urutan abjad = urutan waktu.
prune_prefix() {
  local prefix="$1"
  local keep="$2"
  local keys=()
  local key

  while IFS= read -r key; do
    [ -n "${key}" ] && keys+=("${key}")
  done < <(s3 ls "s3://${BACKUP_BUCKET}/${prefix}/" | awk '{print $4}' | sort)

  local total=${#keys[@]}
  if [ "${total}" -le "${keep}" ]; then
    echo "Retensi ${prefix}: ${total} arsip, belum melewati batas ${keep}."
    return 0
  fi

  local remove=$((total - keep))
  local i
  for ((i = 0; i < remove; i++)); do
    s3 rm "s3://${BACKUP_BUCKET}/${prefix}/${keys[i]}"
  done
  echo "Retensi ${prefix}: ${remove} arsip lama dihapus, ${keep} disimpan."
}

prune_prefix "daily" "${DAILY_KEEP}"
prune_prefix "monthly" "${MONTHLY_KEEP}"

# --- Bukti jalan untuk metrik & alert --------------------------------------
STATE_DIR="$(dirname "${BACKUP_STATE_FILE}")"
mkdir -p "${STATE_DIR}"
date -u +%s > "${BACKUP_STATE_FILE}"

echo "Backup terenkripsi sukses: daily/${ARCHIVE_NAME} (${ARCHIVE_BYTES} byte)"
