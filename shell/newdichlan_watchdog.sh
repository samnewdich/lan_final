#!/bin/bash
# ────────────────────────────────────────────────
# NEWDICH TECHNOLOGY — Watchdog Script
# Runs every minute, fixes anything that breaks
# Runs via cron jobs
# ────────────────────────────────────────────────

LOG="/var/log/newdichlan-watchdog.log"
SSID="NEWDICH TECHNOLOGY"             #YOUR_STARLINK_SSID
PASSWORD="r7yfh860"     #YOUR_STARLINK_PASSWORD
UPSTREAM="wlan0"
DOWNSTREAM="eth0"
GATEWAY_IP="192.168.200.1"
UPSTREAM_GW="192.168.8.1"

# ── 1. Fix IP forwarding if it dropped to 0 ──
FORWARD=$(sysctl -n net.ipv4.ip_forward)
if [ "$FORWARD" != "1" ]; then
    sysctl -w net.ipv4.ip_forward=1
    echo "$(date) — Fixed IP forwarding" >> $LOG
fi

# ── 2. Fix wrong default route ──
if ip route show | grep -q "default via $GATEWAY_IP dev $DOWNSTREAM"; then
    ip route del default via $GATEWAY_IP dev $DOWNSTREAM 2>/dev/null
    echo "$(date) — Removed wrong default route" >> $LOG
fi

# ── 3. Fix MASQUERADE if missing ──
iptables -t nat -C POSTROUTING -o $UPSTREAM -j MASQUERADE 2>/dev/null || {
    iptables -t nat -A POSTROUTING -o $UPSTREAM -j MASQUERADE
    echo "$(date) — Re-added MASQUERADE" >> $LOG
}

# ── 4. Fix INPUT rules if missing ──
iptables -C INPUT -i $DOWNSTREAM -p tcp --dport 8080 -j ACCEPT 2>/dev/null || {
    iptables -A INPUT -i $DOWNSTREAM -p tcp --dport 8080 -j ACCEPT
    echo "$(date) — Re-added INPUT port 8080" >> $LOG
}

iptables -C INPUT -i $DOWNSTREAM -p tcp --dport 3000 -j ACCEPT 2>/dev/null || {
    iptables -A INPUT -i $DOWNSTREAM -p tcp --dport 3000 -j ACCEPT
    echo "$(date) — Re-added INPUT port 3000" >> $LOG
}

# ── 5. Check wlan0 has internet ──
if ! ping -c 1 -W 3 8.8.8.8 > /dev/null 2>&1; then
    echo "$(date) — No internet — reconnecting wlan0..." >> $LOG
    nmcli device wifi connect "$SSID" password "$PASSWORD" ifname $UPSTREAM >> $LOG 2>&1
fi

# ── 6. Check all services are running ──
for SERVICE in wifimanager portal-redirect dnsmasq apache2; do
    if ! systemctl is-active --quiet $SERVICE; then
        systemctl restart $SERVICE
        echo "$(date) — Restarted $SERVICE" >> $LOG
    fi
done