#!/bin/bash
# ────────────────────────────────────────────────
# NEWDICH TECHNOLOGY — Manual Reset Script
# Run this manually when something goes wrong
# ────────────────────────────────────────────────

echo "====== NEWDICH Manual Reset ======"

# Stop all services
echo "[1] Stopping services..."
systemctl stop wifimanager portal-redirect

# Flush all iptables rules
echo "[2] Flushing iptables..."
iptables -F
iptables -t nat -F
iptables -X

# Re-apply base rules
echo "[3] Re-applying base rules..."
iptables -P FORWARD DROP
iptables -t nat -A POSTROUTING -o wlan0 -j MASQUERADE
iptables -A INPUT -i eth0 -p tcp --dport 8080 -j ACCEPT
iptables -A INPUT -i eth0 -p tcp --dport 3000 -j ACCEPT

# Fix IP forwarding
echo "[4] Enabling IP forwarding..."
sysctl -w net.ipv4.ip_forward=1

# Fix default route
echo "[5] Fixing default route..."
ip route del default via 192.168.200.1 dev eth0 2>/dev/null || true

# Restart all services
echo "[6] Restarting all services..."
systemctl restart dnsmasq
systemctl restart apache2
systemctl restart wifimanager
systemctl restart portal-redirect

# Save iptables
echo "[7] Saving iptables..."
netfilter-persistent save

echo ""
echo "====== Status Check ======"
echo "IP Forwarding: $(sysctl -n net.ipv4.ip_forward)"
echo "Default route: $(ip route show | grep default)"
echo ""
systemctl status wifimanager --no-pager | grep Active
systemctl status portal-redirect --no-pager | grep Active
systemctl status dnsmasq --no-pager | grep Active
systemctl status apache2 --no-pager | grep Active
echo ""
echo "====== FORWARD chain ======"
iptables -L FORWARD -n --line-numbers
echo ""
echo "====== NAT POSTROUTING ======"
iptables -t nat -L POSTROUTING -n -v
echo ""
echo "Reset complete."