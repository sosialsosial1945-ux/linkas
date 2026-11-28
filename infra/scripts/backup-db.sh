#!/usr/bin/env bash
# Backup harian terenkripsi PostgreSQL -> Cloudflare R2 (docs/09 bagian 1.4).
# Wajib dijalankan via cron 01:00 WIB dengan file env chmod 600.
set -euo pipefail
umask 077

: "${DATABASE_URL:?DATABASE_URL wajib diisi}"
: "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE wajib diisi}"
: "${BACKUP_BUCKET:?BACKUP_BUCKET wajib diisi}"
: "${STORAGE_ENDPOINT:?STORAGE_ENDPOINT wajib diisi}"
: "${STORAGE_ACCESS_KEY_ID:?STORAGE_ACCESS_KEY_ID wajib diisi}"
: "${STORAGE_SECRET_ACCESS_KEY:?STORAGE_SECRET_ACCESS_KEY wajib diisi}"

TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
WORK_DIR="$(mktemp -d)"
ENC_FILE="${WORK_DIR}/linkkas-${TIMESTAMP}.sql.gz.enc"

cleanup() {
  rm -rf "${WORK_DIR}"
}
trap cleanup EXIT

# Dump -> gzip -> enkripsi AES-256-CBC PBKDF2 langsung di pipeline (tanpa plaintext di disk)
pg_dump "${DATABASE_URL}" --no-owner --no-acl \
  | gzip -9 \
  | openssl enc -aes-256-cbc -salt -pbkdf2 -iter 200000 \
      -pass env:BACKUP_ENCRYPTION_PASSPHRASE \
      -out "${ENC_FILE}"

AWS_ACCESS_KEY_ID="${STORAGE_ACCESS_KEY_ID}" \
AWS_SECRET_ACCESS_KEY="${STORAGE_SECRET_ACCESS_KEY}" \
AWS_DEFAULT_REGION="auto" \
aws s3 cp "${ENC_FILE}" "s3://${BACKUP_BUCKET}/daily/linkkas-${TIMESTAMP}.sql.gz.enc" \
  --endpoint-url "${STORAGE_ENDPOINT}" \
  --no-progress

echo "Backup terenkripsi sukses: daily/linkkas-${TIMESTAMP}.sql.gz.enc"
