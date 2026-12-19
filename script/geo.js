// Offline IP geolocation lookup for QuickJS-ng (--std). No network, no dependencies.
// Loaded by manager.js via std.loadScript(S + '/geo.js'); exports globalThis.mfwGeo.
//
//   mfwGeo(ip, mmdbPath) -> { ip, country, code, region, city, asn, organization, kind, source }
//
// All fields are strings. kind is one of:
//   public    syntactically valid global-range IP (MMDB may still have no record)
//   private   loopback / RFC1918 / ULA / link-local / CGNAT shared space
//   reserved  documentation, benchmarking, multicast, unspecified and other special ranges
//   unknown   input is not a valid IP literal, or classification is impossible
// source is one of:
//   mmdb      country/etc. fields come from a record in the local MMDB file
//   builtin   kind was decided locally; the MMDB was not consulted
//   none      no MMDB data (missing/invalid file, or no record for the IP)
//
// mmdbPath must point to a local GeoLite2-Country-shaped MaxMind DB
// (MetaCubeX/meta-rules-dat country.mmdb recommended; country-lite works but
// many IPs then have no record). The file is only read via seek; it is never
// loaded whole into memory and never written. Country names prefer zh-CN,
// then en; region/city/asn/organization stay empty unless the record itself
// contains them (nothing is guessed). This function never throws.
(function () {
    'use strict';

    var EMPTY = '';

    function result(ip) {
        return {
            ip: ip, country: EMPTY, code: EMPTY, region: EMPTY, city: EMPTY,
            asn: EMPTY, organization: EMPTY, kind: 'unknown', source: 'none'
        };
    }

    function isMap(v) { return v !== null && typeof v === 'object' && !Array.isArray(v); }
    function asStr(v) { return typeof v === 'string' ? v : EMPTY; }

    // ---------- IP literal parsing (strict, no inet_aton shorthand) ----------

    function parseIPv4(s) {
        var parts = s.split('.');
        if (parts.length !== 4) return null;
        var out = [], num = 0;
        for (var i = 0; i < 4; i++) {
            var p = parts[i];
            if (!/^[0-9]{1,3}$/.test(p)) return null;
            if (p.length > 1 && p.charAt(0) === '0') return null; // reject octal-looking forms
            var n = parseInt(p, 10);
            if (n > 255) return null;
            out.push(n);
            num = num * 256 + n;
        }
        return { octets: out, num: num };
    }

    function parseIPv6(s) {
        if (s.indexOf('%') !== -1) return null; // zone ids are not IP literals here
        var str = s;
        if (s.indexOf('.') !== -1) { // embedded IPv4 tail, e.g. ::ffff:1.2.3.4
            var lastColon = s.lastIndexOf(':');
            if (lastColon < 0) return null;
            var v4 = parseIPv4(s.slice(lastColon + 1));
            if (!v4) return null;
            var h1 = ((v4.octets[0] << 8) | v4.octets[1]).toString(16);
            var h2 = ((v4.octets[2] << 8) | v4.octets[3]).toString(16);
            str = s.slice(0, lastColon + 1) + h1 + ':' + h2;
        }
        function groups(part) {
            if (part === EMPTY) return [];
            var pieces = part.split(':'), out = [];
            for (var i = 0; i < pieces.length; i++) {
                if (!/^[0-9a-fA-F]{1,4}$/.test(pieces[i])) return null;
                out.push(parseInt(pieces[i], 16));
            }
            return out;
        }
        var head, tail = null, dc = str.indexOf('::');
        if (dc !== -1) {
            if (str.indexOf('::', dc + 1) !== -1) return null;
            head = groups(str.slice(0, dc));
            tail = groups(str.slice(dc + 2));
            if (head === null || tail === null) return null;
            var missing = 8 - head.length - tail.length;
            if (missing < 1) return null;
            var zeros = [];
            for (var z = 0; z < missing; z++) zeros.push(0);
            head = head.concat(zeros).concat(tail);
        } else {
            head = groups(str);
            if (head === null || head.length !== 8) return null;
        }
        var value = 0n;
        for (var i = 0; i < 8; i++) value = (value << 16n) | BigInt(head[i]);
        return { groups: head, value: value };
    }

    function parseIP(s) {
        if (typeof s !== 'string') return null;
        s = s.trim();
        if (!s || s.length > 45) return null;
        if (s.indexOf(':') !== -1) {
            var v6 = parseIPv6(s);
            return v6 ? { version: 6, groups: v6.groups, value: v6.value } : null;
        }
        if (s.indexOf('.') !== -1) {
            var v4 = parseIPv4(s);
            return v4 ? { version: 4, octets: v4.octets, num: v4.num } : null;
        }
        return null;
    }

    function canonicalIPv6(groups) {
        var i;
        if (groups[0] === 0 && groups[1] === 0 && groups[2] === 0 && groups[3] === 0 &&
            groups[4] === 0 && groups[5] === 0xffff) {
            return '::ffff:' + (groups[6] >> 8) + '.' + (groups[6] & 255) + '.' +
                (groups[7] >> 8) + '.' + (groups[7] & 255);
        }
        var bestStart = -1, bestLen = 0, curStart = -1, curLen = 0;
        for (i = 0; i < 8; i++) {
            if (groups[i] === 0) {
                if (curStart === -1) { curStart = i; curLen = 1; } else curLen++;
                if (curLen > bestLen) { bestLen = curLen; bestStart = curStart; }
            } else { curStart = -1; curLen = 0; }
        }
        if (bestLen < 2) bestStart = -1;
        var parts = [], started = false;
        i = 0;
        while (i < 8) {
            if (i === bestStart) {
                parts.push('');
                i += bestLen;
                started = true;
                continue;
            }
            parts.push(groups[i].toString(16));
            i++;
        }
        var out = parts.join(':');
        if (bestStart === 0) out = ':' + out;
        if (bestStart !== -1 && bestStart + bestLen === 8) out += ':';
        if (out === EMPTY) return '::';
        if (out === ':') return '::';
        if (out === '::') return '::';
        return out;
    }

    function canonical(parsed) {
        if (parsed.version === 4) return parsed.octets.join('.');
        return canonicalIPv6(parsed.groups);
    }

    // ---------- Built-in range classification ----------

    function ip4num(a, b, c, d) { return ((a * 256 + b) * 256 + c) * 256 + d; }
    function inNet4(v, net, bits) { return (v >>> (32 - bits)) === (net >>> (32 - bits)); }

    function classifyIPv4(v) {
        if (inNet4(v, ip4num(0, 0, 0, 0), 8)) return 'reserved';        // 0.0.0.0/8 "this host"
        if (inNet4(v, ip4num(10, 0, 0, 0), 8)) return 'private';        // RFC1918
        if (inNet4(v, ip4num(100, 64, 0, 0), 10)) return 'private';     // CGNAT shared space
        if (inNet4(v, ip4num(127, 0, 0, 0), 8)) return 'private';       // loopback
        if (inNet4(v, ip4num(169, 254, 0, 0), 16)) return 'private';    // link-local
        if (inNet4(v, ip4num(172, 16, 0, 0), 12)) return 'private';     // RFC1918
        if (inNet4(v, ip4num(192, 0, 0, 0), 24)) return 'reserved';     // IETF special (incl. NAT64 WKP)
        if (inNet4(v, ip4num(192, 0, 2, 0), 24)) return 'reserved';     // TEST-NET-1
        if (inNet4(v, ip4num(192, 168, 0, 0), 16)) return 'private';    // RFC1918
        if (inNet4(v, ip4num(198, 18, 0, 0), 15)) return 'reserved';    // benchmarking
        if (inNet4(v, ip4num(198, 51, 100, 0), 24)) return 'reserved';  // TEST-NET-2
        if (inNet4(v, ip4num(203, 0, 113, 0), 24)) return 'reserved';   // TEST-NET-3
        if (inNet4(v, ip4num(224, 0, 0, 0), 4)) return 'reserved';      // multicast
        if (inNet4(v, ip4num(240, 0, 0, 0), 4)) return 'reserved';      // reserved + broadcast
        return 'public';
    }

    function classifyIPv6(v) {
        if (v === 0n) return 'reserved';                                // :: unspecified
        if (v === 1n) return 'private';                                 // ::1 loopback
        var hi96 = v >> 32n;
        if (hi96 === 0xffffn) return classifyIPv4(Number(v & 0xffffffffn)); // ::ffff:a.b.c.d
        if (hi96 === 0n) return 'reserved';                             // ::a.b.c.d (deprecated)
        if (hi96 === ((0x64n << 80n) | (0xff9bn << 64n))) {             // 64:ff9b::/96 NAT64 WKP
            return classifyIPv4(Number(v & 0xffffffffn));
        }
        if ((v >> 96n) === ((0x2001n << 16n) | 0xdb8n)) return 'reserved'; // 2001:db8::/32 documentation
        if ((v >> 80n) === ((0x2001n << 32n) | (0x2n << 16n))) return 'reserved'; // 2001:2::/48 benchmarking
        if ((v >> 100n) === ((0x2001n << 12n) | 0x1n)) return 'reserved';  // 2001:10::/28 ORCHID (deprecated)
        if ((v >> 64n) === 0x100n) return 'reserved';                   // 100::/64 discard-only
        if ((v >> 121n) === 0x7en) return 'private';                    // fc00::/7 unique-local
        if ((v >> 118n) === 0x3fan) return 'private';                   // fe80::/10 link-local
        if ((v >> 118n) === 0x3fbn) return 'private';                   // fec0::/10 site-local (deprecated)
        if ((v >> 120n) === 0xffn) return 'reserved';                   // ff00::/8 multicast
        return 'public';
    }

    function classify(parsed) {
        return parsed.version === 4 ? classifyIPv4(parsed.num) : classifyIPv6(parsed.value);
    }

    // ---------- MMDB reader: seek-based, bounded memory ----------

    function corrupt() { throw new Error('corrupt mmdb'); }

    function utf8Decode(bytes) {
        var out = EMPTY, i = 0, len = bytes.length;
        while (i < len) {
            var b = bytes[i], cp = -1, advance = 1;
            if (b < 0x80) { cp = b; advance = 1; }
            else if (b >= 0xc2 && b <= 0xdf && i + 1 < len && (bytes[i + 1] & 0xc0) === 0x80) {
                cp = ((b & 0x1f) << 6) | (bytes[i + 1] & 0x3f); advance = 2;
            } else if (b >= 0xe0 && b <= 0xef && i + 2 < len &&
                       (bytes[i + 1] & 0xc0) === 0x80 && (bytes[i + 2] & 0xc0) === 0x80) {
                cp = ((b & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
                advance = 3;
                if (cp < 0x800 || (cp >= 0xd800 && cp <= 0xdfff)) cp = -1;
            } else if (b >= 0xf0 && b <= 0xf4 && i + 3 < len &&
                       (bytes[i + 1] & 0xc0) === 0x80 && (bytes[i + 2] & 0xc0) === 0x80 &&
                       (bytes[i + 3] & 0xc0) === 0x80) {
                cp = ((b & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) |
                     ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
                advance = 4;
                if (cp < 0x10000 || cp > 0x10ffff) cp = -1;
            }
            out += cp >= 0 ? String.fromCodePoint(cp) : '\ufffd';
            i += advance;
        }
        return out;
    }

    // Random-access reader over one logical section of the file. Only an
    // 8 KiB sliding window is kept in memory; syscalls happen on demand.
    function makeReader(file, base, size) {
        var winStart = -1, win = null;
        function byteAt(off) {
            if (off < 0 || off >= size) corrupt();
            if (win !== null && off >= winStart && off < winStart + win.length) return win[off - winStart];
            file.seek(base + off, 0);
            win = new Uint8Array(file.readAsArrayBuffer(Math.min(8192, size - off)));
            winStart = off;
            if (win.length === 0) corrupt();
            return win[off - winStart];
        }
        function bytesAt(off, n) {
            var out = new Uint8Array(n);
            for (var i = 0; i < n; i++) out[i] = byteAt(off + i);
            return out;
        }
        function uintAt(off, n) { // big-endian, n <= 8
            var v = 0n;
            for (var i = 0; i < n; i++) v = (v << 8n) | BigInt(byteAt(off + i));
            return v;
        }
        return { size: size, byteAt: byteAt, bytesAt: bytesAt, uintAt: uintAt };
    }

    // MMDB data decoder. Returns [value, nextOffset]. Pointers are logical
    // offsets within the section this reader covers.
    function decode(reader, off, depth) {
        if (depth > 32 || off < 0 || off >= reader.size) corrupt();
        var pos = off;
        var ctrl = reader.byteAt(pos); pos++;
        var type = ctrl >> 5, size = ctrl & 0x1f;
        if (type === 0) { type = reader.byteAt(pos) + 7; pos++; }
        if (type === 1) { // pointer
            var ptrSize = (size >> 3) & 3, val = size & 7, target;
            if (ptrSize === 0) { target = (val << 8) | reader.byteAt(pos); pos++; }
            else if (ptrSize === 1) { target = ((val << 16) | (reader.byteAt(pos) << 8) | reader.byteAt(pos + 1)) + 2048; pos += 2; }
            else if (ptrSize === 2) { target = ((val << 24) | (reader.byteAt(pos) << 16) | (reader.byteAt(pos + 1) << 8) | reader.byteAt(pos + 2)) + 526336; pos += 3; }
            else { target = Number(reader.uintAt(pos, 4)); pos += 4; }
            return [decode(reader, target, depth + 1)[0], pos];
        }
        var n;
        if (type === 14) { n = size; } // boolean: the size bits are the value, no payload
        else if (size < 29) n = size;
        else if (size === 29) { n = 29 + reader.byteAt(pos); pos++; }
        else if (size === 30) { n = 285 + Number(reader.uintAt(pos, 2)); pos += 2; }
        else { n = 65821 + Number(reader.uintAt(pos, 4)); pos += 4; }
        if (n > reader.size) corrupt();
        var i, v;
        switch (type) {
            case 2: return [utf8Decode(reader.bytesAt(pos, n)), pos + n]; // utf8_string
            case 3: { // double
                if (n !== 8) corrupt();
                var dv = new DataView(reader.bytesAt(pos, 8).buffer);
                return [dv.getFloat64(0, false), pos + n];
            }
            case 4: return [EMPTY, pos + n]; // bytes: unused here, skipped without reading
            case 5: case 6: return [Number(reader.uintAt(pos, n)), pos + n]; // uint16/32
            case 7: { // map
                var map = {};
                for (i = 0; i < n; i++) {
                    var k = decode(reader, pos, depth + 1); pos = k[1];
                    if (typeof k[0] !== 'string') corrupt();
                    var val2 = decode(reader, pos, depth + 1); pos = val2[1];
                    map[k[0]] = val2[0];
                }
                return [map, pos];
            }
            case 8: { // int32
                v = reader.uintAt(pos, n);
                var max = 1n << BigInt(n * 8);
                if (n > 0 && v >= (max >> 1n)) v -= max;
                return [Number(v), pos + n];
            }
            case 9: case 10: return [String(reader.uintAt(pos, n)), pos + n]; // uint64/128 kept exact as string
            case 11: { // array
                var arr = [];
                for (i = 0; i < n; i++) { var e = decode(reader, pos, depth + 1); pos = e[1]; arr.push(e[0]); }
                return [arr, pos];
            }
            case 14: return [n !== 0, pos]; // boolean
            case 15: { // float
                if (n !== 4) corrupt();
                var fv = new DataView(reader.bytesAt(pos, 4).buffer);
                return [fv.getFloat32(0, false), pos + n];
            }
            default: corrupt();
        }
    }

    var MARKER = [0xab, 0xcd, 0xef, 0x4d, 0x61, 0x78, 0x4d, 0x69, 0x6e, 0x64, 0x2e, 0x63, 0x6f, 0x6d];

    function findMetadata(file, fileSize) {
        var start = Math.max(0, fileSize - 65536); // metadata sits at EOF; bounded tail scan
        file.seek(start, 0);
        var bytes = new Uint8Array(file.readAsArrayBuffer(fileSize - start));
        var last = -1;
        for (var i = 0; i + MARKER.length <= bytes.length; i++) {
            var match = true;
            for (var j = 0; j < MARKER.length; j++) {
                if (bytes[i + j] !== MARKER[j]) { match = false; break; }
            }
            if (match) last = i;
        }
        return last < 0 ? -1 : start + last + MARKER.length;
    }

    function readNode(file, meta, node, bit) {
        var rs = meta.recordSize, nodeBytes = rs / 4, off = node * nodeBytes;
        file.seek(off, 0);
        var b = new Uint8Array(file.readAsArrayBuffer(nodeBytes));
        if (b.length < nodeBytes) corrupt();
        if (rs === 24) {
            return bit === 0 ? ((b[0] << 16) | (b[1] << 8) | b[2])
                             : ((b[3] << 16) | (b[4] << 8) | b[5]);
        }
        if (rs === 28) {
            var mid = b[3];
            return bit === 0 ? (((mid >> 4) & 0x0f) * 16777216 + (b[0] << 16) + (b[1] << 8) + b[2])
                             : ((mid & 0x0f) * 16777216 + (b[4] << 16) + (b[5] << 8) + b[6]);
        }
        return b[0] * 16777216 + b[1] * 65536 + b[2] * 256 + b[3]; // 32-bit records
    }

    // Returns a decoded record, or null when the tree has no entry.
    function traverse(file, meta, dataReader, bits) {
        var node = 0;
        for (var i = 0; i < bits.length; i++) {
            node = readNode(file, meta, node, bits[i]);
            if (node > meta.nodeCount) {
                var ptr = node - meta.nodeCount - 16;
                if (ptr < 0 || ptr >= dataReader.size) corrupt();
                var rec = decode(dataReader, ptr, 0)[0];
                return isMap(rec) ? rec : null;
            }
            if (node === meta.nodeCount) return null;
        }
        return null;
    }

    function bitsFrom128(v) {
        var bits = [];
        for (var i = 127; i >= 0; i--) bits.push(Number((v >> BigInt(i)) & 1n));
        return bits;
    }
    function bitsFrom32(num) {
        var bits = [];
        for (var i = 31; i >= 0; i--) bits.push((num >>> i) & 1);
        return bits;
    }

    function pickName(names) {
        if (!isMap(names)) return EMPTY;
        var keys = ['zh-CN', 'zh', 'en'], i;
        for (i = 0; i < keys.length; i++) {
            if (typeof names[keys[i]] === 'string' && names[keys[i]]) return names[keys[i]];
        }
        return EMPTY;
    }

    function cleanCode(iso) {
        if (typeof iso !== 'string') return EMPTY;
        iso = iso.trim();
        return /^[A-Za-z0-9][A-Za-z0-9-]{0,19}$/.test(iso) ? iso.toUpperCase() : EMPTY;
    }

    function fillFromRecord(out, record) {
        var country = isMap(record.country) ? record.country : null;
        var registered = isMap(record.registered_country) ? record.registered_country : null;
        var src = country || registered;
        if (src) {
            out.code = cleanCode(typeof src.iso_code === 'string' ? src.iso_code : EMPTY);
            out.country = pickName(src.names);
            if (!out.code && typeof record.country === 'string') out.code = cleanCode(record.country);
        }
        if (Array.isArray(record.subdivisions) && isMap(record.subdivisions[0])) {
            out.region = pickName(record.subdivisions[0].names);
        }
        if (isMap(record.city)) out.city = pickName(record.city.names);
        var asn = record.autonomous_system_number;
        if (typeof asn === 'number' && isFinite(asn) && asn >= 0) out.asn = String(Math.trunc(asn));
        else if (typeof asn === 'string' && /^[0-9]+$/.test(asn)) out.asn = asn;
        out.organization = asStr(record.autonomous_system_organization);
        out.source = 'mmdb';
        if (out.code === 'PRIVATE') out.kind = 'private';
    }

    function lookupInDb(out, parsed, mmdbPath) {
        if (typeof std === 'undefined' || typeof os === 'undefined' ||
            typeof mmdbPath !== 'string' || !mmdbPath || mmdbPath.indexOf('\0') !== -1) return;
        var st = os.stat(mmdbPath);
        if (!st || st[1] !== 0 || !st[0] || typeof st[0].size !== 'number' || st[0].size <= 0) return;
        if ((st[0].mode & 61440) !== 32768) return; // regular files only
        var file = std.open(mmdbPath, 'rb');
        if (!file) return;
        try {
            var fileSize = st[0].size;
            var metaStart = findMetadata(file, fileSize);
            if (metaStart < 0) return;
            var metaReader = makeReader(file, metaStart, fileSize - metaStart);
            var meta = decode(metaReader, 0, 0)[0];
            if (!isMap(meta) || meta.binary_format_major_version !== 2) return;
            var nodeCount = meta.node_count, recordSize = meta.record_size, ipVersion = meta.ip_version;
            if (!Number.isInteger(nodeCount) || nodeCount <= 0) return;
            if (recordSize !== 24 && recordSize !== 28 && recordSize !== 32) return;
            if (ipVersion !== 4 && ipVersion !== 6) return;
            var metaObj = { nodeCount: nodeCount, recordSize: recordSize };
            var searchStart = nodeCount * (recordSize / 4) + 16;
            if (searchStart > fileSize) return;
            var dataReader = makeReader(file, searchStart, fileSize - searchStart);
            var record = null;
            if (ipVersion === 4) {
                if (parsed.version !== 4) return;
                record = traverse(file, metaObj, dataReader, bitsFrom32(parsed.num));
            } else if (parsed.version === 6) {
                record = traverse(file, metaObj, dataReader, bitsFrom128(parsed.value));
            } else {
                // IPv4 in an IPv6 tree: MaxMind writers alias ::ffff/96; fall
                // back to the ::/96 alias when the tree only carries that one.
                record = traverse(file, metaObj, dataReader, bitsFrom128((0xffffn << 32n) | BigInt(parsed.num)));
                if (record === null) {
                    record = traverse(file, metaObj, dataReader, bitsFrom128(BigInt(parsed.num)));
                }
            }
            if (record !== null) fillFromRecord(out, record);
        } catch (e) {
            // Corrupt/truncated DB: keep the built-in classification, no data.
        } finally {
            try { file.close(); } catch (e2) { /* ignore */ }
        }
    }

    // ---------- Public entry point ----------

    globalThis.mfwGeo = function (ip, mmdbPath) {
        var raw = typeof ip === 'string' ? ip.trim() : EMPTY;
        var out = result(raw);
        try {
            var parsed = parseIP(raw);
            if (!parsed) return out; // kind unknown, source none
            out.ip = canonical(parsed);
            out.kind = classify(parsed);
            if (out.kind !== 'public') {
                out.source = 'builtin';
                return out;
            }
            lookupInDb(out, parsed, mmdbPath);
        } catch (e) {
            // Never throw into the control plane; return whatever is certain.
        }
        return out;
    };
})();
