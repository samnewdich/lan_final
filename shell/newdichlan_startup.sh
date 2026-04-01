#!/bin/bash
# ────────────────────────────────────────────────
# NEWDICH TECHNOLOGY — Master Startup Script
# Runs on boot, sets up everything automatically
# ────────────────────────────────────────────────

LOG="/var/log/newdichlan-startup.log"
SSID="NEWDICH TECHNOLOGY"            #Your YOUR_STARLINK_SSID 
PASSWORD="r7yfh860"    #YOUR_STARLINK_PASSWORD
UPSTREAM="wlan0"
DOWNSTREAM="eth0"
GATEWAY_IP="192.168.200.1"
UPSTREAM_GW="192.168.8.1"

echo "========================================" >> $LOG
echo "NEWDICH Startup — $(date)" >> $LOG

# ── 1. Wait for wlan0 to be ready ──
echo "[1] Waiting for wlan0..." >> $LOG
MAX_WAIT=60
COUNT=0
while ! ip a show $UPSTREAM | grep -q "inet "; do
    sleep 2
    COUNT=$((COUNT + 2))
    if [ $COUNT -ge $MAX_WAIT ]; then
        echo "[1] wlan0 timeout — trying to reconnect..." >> $LOG
        nmcli device wifi connect "$SSID" password "$PASSWORD" ifname $UPSTREAM >> $LOG 2>&1
        sleep 5
        break
    fi
done
echo "[1] wlan0 ready" >> $LOG

# ── 2. Enable IP forwarding ──
echo "[2] Enabling IP forwarding..." >> $LOG
echo "net.ipv4.ip_forward=1" > /etc/sysctl.d/99-newdich.conf
sysctl -w net.ipv4.ip_forward=1 >> $LOG 2>&1
echo "[2] IP forwarding enabled" >> $LOG

# ── 3. Fix default route ──
echo "[3] Checking default route..." >> $LOG
if ip route show | grep -q "default via $GATEWAY_IP dev $DOWNSTREAM"; then
    ip route del default via $GATEWAY_IP dev $DOWNSTREAM 2>/dev/null
    echo "[3] Removed wrong default route" >> $LOG
fi
if ! ip route show | grep -q "default via $UPSTREAM_GW dev $UPSTREAM"; then
    ip route add default via $UPSTREAM_GW dev $UPSTREAM 2>/dev/null
    echo "[3] Added correct default route" >> $LOG
fi
echo "[3] Default route OK" >> $LOG

# ── 4. Set FORWARD policy to DROP ──
echo "[4] Setting FORWARD policy..." >> $LOG
iptables -P FORWARD DROP
echo "[4] FORWARD DROP set" >> $LOG

# ── 5. Add MASQUERADE if missing ──
echo "[5] Checking MASQUERADE..." >> $LOG
iptables -t nat -C POSTROUTING -o $UPSTREAM -j MASQUERADE 2>/dev/null || \
iptables -t nat -A POSTROUTING -o $UPSTREAM -j MASQUERADE
echo "[5] MASQUERADE ensured" >> $LOG

# ── 6. Allow INPUT to portal ports ──
echo "[6] Setting INPUT rules..." >> $LOG
iptables -C INPUT -i $DOWNSTREAM -p tcp --dport 8080 -j ACCEPT 2>/dev/null || \
iptables -A INPUT -i $DOWNSTREAM -p tcp --dport 8080 -j ACCEPT

iptables -C INPUT -i $DOWNSTREAM -p tcp --dport 3000 -j ACCEPT 2>/dev/null || \
iptables -A INPUT -i $DOWNSTREAM -p tcp --dport 3000 -j ACCEPT
echo "[6] INPUT rules ensured" >> $LOG

# ── 7. Verify internet connectivity ──
echo "[7] Testing internet..." >> $LOG
if ping -c 2 -W 3 8.8.8.8 > /dev/null 2>&1; then
    echo "[7] Internet OK" >> $LOG
else
    echo "[7] No internet — retrying wlan0 connection..." >> $LOG
    nmcli device wifi connect "$SSID" password "$PASSWORD" ifname $UPSTREAM >> $LOG 2>&1
    sleep 5
fi

echo "Startup complete — $(date)" >> $LOG
echo "========================================" >> $LOG