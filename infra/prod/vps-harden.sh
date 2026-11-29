#!/usr/bin/env bash
# Hardening dasar VPS Ubuntu/Debian untuk produksi LinkKas (docs/09 bagian 1.2 & 1.4).
# Jalankan sebagai root/sudo SEBELUM menjalankan docker-compose.prod.yml:
#   sudo bash infra/prod/vps-harden.sh
#
# PENTING: Pastikan SSH public key Anda sudah terpasang di ~/.ssh/authorized_keys
#          sebelum menjalankan script ini, karena login SSH pakai password akan dimatikan.
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Harus dijalankan dengan sudo/root." >&2
  exit 1
fi

SSH_PORT="${SSH_PORT:-22}"
APP_DIR="${APP_DIR:-/opt/linkkas}"

echo "[1/6] Memastikan SSH public key tersedia sebelum mematikan password login..."
if ! grep -Eq 'ssh-(ed25519|rsa)|ecdsa-sha2' /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys 2>/dev/null; then
  echo "ABORT: Tidak ditemukan SSH public key di authorized_keys! Pasang SSH key dulu agar tidak terkunci." >&2
  exit 1
fi

echo "[2/6] Update paket & pasang UFW, fail2ban, dan unattended-upgrades..."
apt-get update -qq
DEBIAN_FRONTEND=noninteractive apt-get install -y -qq ufw fail2ban unattended-upgrades

echo "[3/6] Konfigurasi Firewall UFW (default deny incoming; hanya SSH, HTTP 80, HTTPS 443)..."
ufw default deny incoming
ufw default allow outgoing
ufw limit "${SSH_PORT}/tcp" comment "SSH rate-limited"
ufw allow 80/tcp comment "HTTP Caddy ACME & redirect"
ufw allow 443/tcp comment "HTTPS Caddy"
ufw --force enable

echo "[4/6] Hardening SSH (matikan PasswordAuthentication & Root Password Login)..."
cat >/etc/ssh/sshd_config.d/99-linkkas-hardening.conf <<'EOF'
PermitRootLogin prohibit-password
PasswordAuthentication no
KbdInteractiveAuthentication no
ChallengeResponseAuthentication no
PubkeyAuthentication yes
MaxAuthTries 3
LoginGraceTime 30
X11Forwarding no
AllowTcpForwarding no
EOF
sshd -t
systemctl reload ssh 2>/dev/null || systemctl reload sshd

echo "[5/6] Aktifkan fail2ban & automatic security updates..."
cat >/etc/fail2ban/jail.d/linkkas-sshd.local <<EOF
[sshd]
enabled = true
port = ${SSH_PORT}
maxretry = 5
bantime = 1h
findtime = 10m
EOF
systemctl enable --now fail2ban
dpkg-reconfigure -f noninteractive unattended-upgrades

echo "[6/6] Kunci direktori log internal (root-only 700/600), retensi otomatis 90 hari & cron backup 01:00 WIB..."
install -d -m 700 -o root -g root /var/log/linkkas
touch /var/log/linkkas/backup.log
chown root:root /var/log/linkkas/backup.log
chmod 600 /var/log/linkkas/backup.log

cat >/etc/logrotate.d/linkkas <<'EOF'
/var/log/linkkas/*.log {
  daily
  rotate 90
  compress
  delaycompress
  missingok
  notifempty
  create 0600 root root
}
EOF
chmod 644 /etc/logrotate.d/linkkas

cat >/etc/cron.d/linkkas-backup <<EOF
SHELL=/bin/bash
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin
# 18:00 UTC = 01:00 WIB setiap hari
0 18 * * * root umask 077 && set -a && . ${APP_DIR}/infra/prod/.env.prod && set +a && ${APP_DIR}/infra/scripts/backup-db.sh >> /var/log/linkkas/backup.log 2>&1
EOF
chmod 600 /etc/cron.d/linkkas-backup

echo "Hardening VPS selesai. Verifikasi firewall:"
ufw status verbose
