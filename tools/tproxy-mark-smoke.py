"""Static regression for the single native-TUN UID capture path."""
from pathlib import Path
import re

ROOT = Path(__file__).resolve().parents[1]
tun = (ROOT / 'script/tun.sh').read_text(encoding='utf-8')
runner = (ROOT / 'script/runner.js').read_text(encoding='utf-8')
runtime = (ROOT / 'script/runtime.sh').read_text(encoding='utf-8')
legacy = (ROOT / 'script/tproxy.sh').read_text(encoding='utf-8')
manager = (ROOT / 'script/manager.js').read_text(encoding='utf-8')


def check(pattern, label, text):
    if not re.search(pattern, text, re.M):
        raise SystemExit('missing TUN behavior: ' + label)


check(r"tun: \{ enable:true, device:'mfw-tun', stack:'gvisor', 'auto-route':false, 'auto-redirect':false,", 'single gVisor TUN stack with auto route disabled', runner)
check(r"stack: gvisor", 'TUN readiness gate requires the gVisor stack', manager)
check(r"'dns-mode':'disabled', 'dns-hijack':\['any:53','tcp://any:53'\]", 'TUN DNS hijack handles UDP and TCP port 53', runner)
if "'tproxy-port'" in runner or "type: 'tproxy'" in runner or "type:'tproxy'" in runner:
    raise SystemExit('generated config must not enable a second TPROXY listener')
check(r'^MARK=0x80000000/0x80000000$', 'dedicated masked marker', tun)
check(r'xt\(\) \{ "\$XT" -w 4 -t mangle "\$@"; \}', 'all capture rules use the mangle wrapper', tun)
check(r'xt -A MFW_TUN -p "\$proto" -m owner --uid-owner "\$uid" -j MARK --set-xmark "\$MARK"', 'only mode marks selected app UIDs', tun)
check(r'xt -A MFW_TUN -m owner --uid-owner "\$uid" -j RETURN', 'bypass mode excludes selected app UIDs', tun)
check(r'if \[ "\$mode" = bypass \]; then[\s\S]*?xt -A MFW_TUN -p "\$proto" -j MARK --set-xmark "\$MARK"', 'bypass mode routes remaining app traffic', tun)
check(r'route route add default dev "\$TUN_DEV" table "\$TABLE"', 'marked traffic uses a default route through the TUN', tun)
check(r'route rule add pref "\$PREF" fwmark "\$MARK" lookup "\$TABLE"', 'masked UID mark selects the dedicated TUN route table', tun)
check(r'route rule add pref "\$PREF" uidrange "\$uid_start-\$uid_end" lookup "\$TABLE"', 'UID policy rules select the TUN table before OUTPUT hooks', tun)
check(r'route rule del pref "\$PREF" uidrange "\$uid_start-\$uid_end" lookup "\$TABLE"', 'UID policy rules are removed during teardown', tun)
if re.search(r'route rule (?:add|del).*ipproto', tun):
    raise SystemExit('UID policy rules must not depend on the unsupported ipproto selector')
check(r'route route add throw "\$net" table "\$TABLE"', 'direct destinations bypass table 100 via throw routes', tun)
check(r'route route del throw "\$net" table "\$TABLE"', 'throw routes are removed during teardown', tun)
check(r'has_uid_rule\(\) \{', 'active state verifies the UID policy rules', tun)
check(r'xt -A OUTPUT -j MFW_TUN && active_one', 'capture attaches only to local OUTPUT', tun)
check(r'route route del default dev "\$TUN_DEV" table "\$TABLE"', 'owned TUN route is removed during teardown', tun)
check(r'printf .+ "\$BOOT" >"\$OWN(?:\.route|\.rule|\.uid)?"', 'each policy object records boot ownership', tun)
check(r'for chain in MFW_TUN MFW_OUT MFW_PRE; do', 'foreign capture chains are rejected before installation', tun)
check(r'iptables -w 4 -t nat -nL MFW_DNS', 'foreign legacy DNS NAT is rejected before installation', tun)
check(r'legacy_cleanup\(\)[\s\S]*?HELPER" disable', 'legacy TPROXY cleanup remains available', tun)
check(r'if \[ "\$clear_rc" -eq 0 \]; then rm -f "\$D/tun\.state"', 'TUN state is cleared only after both stacks roll back', tun)
check(r'owned "\$D/tun\.state" && tun_ready', 'status requires the current TUN state and live interface', tun)
check(r'fdinfo/\*', 'TUN readiness verifies a core fd owns the interface', tun)
check(r'route route show table "\$TABLE" 2>&1', 'preflight handles absent route tables explicitly', tun)
check(r'needsTunMigration\(yaml\)', 'manager detects old active configs during initialization', manager)
check(r'case .tun-config-ready.', 'manager exposes a TUN-only startup gate', manager)
check(r'rebuildActiveForTun\(db\)', 'manager rebuilds an old active config through the isolated path', manager)
if 'PREROUTING' in tun or ' -j TPROXY' in tun or 'xt nat' in tun:
    raise SystemExit('TUN capture must not mix in TPROXY or DNS NAT')
check(r'T=\$M/script/tun\.sh[\s\S]*?LEGACY_T=\$M/script/tproxy\.sh', 'runtime selects TUN and retains legacy cleanup helper', runtime)
check(r'core_exe_owned\(\)', 'core restart recognizes module-owned old and new executable paths', runtime)
check(r'拒绝清除仍在运行但身份不匹配', 'core PID is not discarded when a live foreign process is recorded', runtime)
check(r'tun_ready\(\) \{[\s\S]*?mfw-tun', 'runtime waits for the native TUN device', runtime)
check(r"--user-agent .+mihomo-flclash-webui/1\.2\.18", 'runtime user-agent matches module version', runtime)
check(r'^LEGACY_MARK=1/0xffffffff$', 'legacy full-word mark remains recognizable for cleanup', legacy)
check(r'旧 TPROXY 接管已禁用', 'legacy helper cannot re-enable TPROXY capture', legacy)
print('TUN-only regression: gVisor TCP/UDP stack, masked UID policy, DNS hijack, owned route rollback, migration guard and no TPROXY/NAT mixing OK')
