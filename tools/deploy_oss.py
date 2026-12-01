#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""零第三方依赖阿里云 OSS 静态站点部署脚本（专用于 docs/ -> OSS 私有桶）。

特性：
- 仅使用 Python 标准库（hmac/hashlib/urllib），无需安装 ossutil 或 oss2；
- 严格排除本地天地图测试文件（satellite.html、src/satellite.js）及杂项；
- 对 .geojson/.json/.js/.css/.html/.svg/.md/.txt 自动 Gzip 预压缩并设置 Content-Encoding: gzip，
  彻底解决阿里云 CDN 默认不压缩 .geojson 的带宽浪费问题；
- 对 .pmtiles/.pbf/.woff2/.png/.jpg 保持原生未压缩（identity），确保 PMTiles 的 HTTP Range 字节范围读取正常；
- 分层设置 Cache-Control（HTML 短缓存，数据/JS 30天，字体/图片/PMTiles 365天 immutable）。

用法示例：
  python -X utf8 tools/deploy_oss.py --bucket incimathcal --endpoint oss-cn-shanghai.aliyuncs.com \\
      --ak-id-file /path/to/ak_id --ak-secret-file /path/to/ak_secret
  # 或设置环境变量 OSS_ACCESS_KEY_ID / OSS_ACCESS_KEY_SECRET 后直接运行：
  python -X utf8 tools/deploy_oss.py --bucket incimathcal --endpoint oss-cn-shanghai.aliyuncs.com
"""

import argparse
import base64
import datetime
import email.utils
import gzip
import hashlib
import hmac
import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_SRC = ROOT / "docs"

EXCLUDE_REL = {
    "satellite.html",
    "src/satellite.js",
    ".DS_Store",
    "Thumbs.db",
    "assets/vendor/.gitkeep",
}

GZIP_EXTS = {".geojson", ".json", ".js", ".css", ".html", ".svg", ".md", ".txt"}

CONTENT_TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".geojson": "application/geo+json; charset=utf-8",
    ".pmtiles": "application/vnd.pmtiles",
    ".pbf": "application/x-protobuf",
    ".woff2": "font/woff2",
    ".svg": "image/svg+xml; charset=utf-8",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".md": "text/markdown; charset=utf-8",
    ".txt": "text/plain; charset=utf-8",
}


def cache_control_for(rel: str) -> str:
    ext = Path(rel).suffix.lower()
    if ext == ".html" or rel in ("net/site_config.json", "net/site_meta.json"):
        return "public, max-age=60, must-revalidate"
    if ext in {".pmtiles", ".woff2", ".pbf", ".png", ".ico", ".jpg", ".jpeg", ".svg"}:
        return "public, max-age=31536000, immutable"
    return "public, max-age=2592000"


def _pop_percent_encode(s: str) -> str:
    return urllib.parse.quote(str(s), safe="-_.~")


def refresh_cdn_urls(urls, ak_id: str, ak_secret: str):
    """Call Alibaba Cloud CDN RefreshObjectCaches via POP API v1 (stdlib only)."""
    if not urls:
        return None
    params = {
        "Format": "JSON",
        "Version": "2018-05-10",
        "AccessKeyId": ak_id,
        "SignatureMethod": "HMAC-SHA1",
        "Timestamp": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "SignatureVersion": "1.0",
        "SignatureNonce": str(uuid.uuid4()),
        "Action": "RefreshObjectCaches",
        "ObjectType": "File",
        "ObjectPath": "\n".join(urls),
    }
    canon = "&".join(f"{_pop_percent_encode(k)}={_pop_percent_encode(v)}" for k, v in sorted(params.items()))
    sts = f"POST&%2F&{_pop_percent_encode(canon)}"
    sig = base64.b64encode(hmac.new((ak_secret + "&").encode("utf-8"), sts.encode("utf-8"), hashlib.sha1).digest()).decode("ascii")
    params["Signature"] = sig
    data = urllib.parse.urlencode(params).encode("utf-8")
    req = urllib.request.Request(
        "https://cdn.aliyuncs.com/",
        data=data,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        return json.loads(resp.read().decode("utf-8"))


def oss_sign(method: str, content_md5: str, content_type: str, date_str: str,
             canonical_resource: str, ak_secret: str) -> str:
    string_to_sign = f"{method}\n{content_md5}\n{content_type}\n{date_str}\n{canonical_resource}"
    sig = hmac.new(ak_secret.encode("utf-8"), string_to_sign.encode("utf-8"), hashlib.sha1).digest()
    return base64.b64encode(sig).decode("ascii")


def head_object(bucket: str, endpoint: str, key: str, ak_id: str, ak_secret: str):
    date_str = email.utils.formatdate(usegmt=True)
    resource = f"/{bucket}/{key}"
    auth = f"OSS {ak_id}:{oss_sign('HEAD', '', '', date_str, resource, ak_secret)}"
    url = f"https://{bucket}.{endpoint}/{urllib.parse.quote(key, safe='/')}"
    req = urllib.request.Request(url, method="HEAD", headers={"Date": date_str, "Authorization": auth})
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return {k.lower(): v for k, v in resp.headers.items()}
    except urllib.error.HTTPError as e:
        if e.code == 404:
            return None
        raise


def put_object(bucket: str, endpoint: str, key: str, body: bytes, content_type: str,
               cache_control: str, content_encoding: str, ak_id: str, ak_secret: str):
    md5_b64 = base64.b64encode(hashlib.md5(body).digest()).decode("ascii")
    date_str = email.utils.formatdate(usegmt=True)
    resource = f"/{bucket}/{key}"
    auth = f"OSS {ak_id}:{oss_sign('PUT', md5_b64, content_type, date_str, resource, ak_secret)}"
    url = f"https://{bucket}.{endpoint}/{urllib.parse.quote(key, safe='/')}"
    headers = {
        "Date": date_str,
        "Authorization": auth,
        "Content-Type": content_type,
        "Content-MD5": md5_b64,
        "Content-Length": str(len(body)),
        "Cache-Control": cache_control,
    }
    if content_encoding:
        headers["Content-Encoding"] = content_encoding
    req = urllib.request.Request(url, data=body, method="PUT", headers=headers)
    with urllib.request.urlopen(req, timeout=180) as resp:
        return resp.status, resp.headers.get("ETag", "").strip('"').lower()


def read_secret(val: str, file_path: str, env_name: str) -> str:
    if val:
        return val.strip()
    if file_path:
        return Path(file_path).read_text(encoding="utf-8").strip()
    return os.environ.get(env_name, "").strip()


def main():
    ap = argparse.ArgumentParser(description="Upload docs/ static site to Alibaba Cloud OSS")
    ap.add_argument("--bucket", default="incimathcal")
    ap.add_argument("--endpoint", default="oss-cn-shanghai.aliyuncs.com")
    ap.add_argument("--prefix", default="", help="Optional key prefix, e.g. shmetro/")
    ap.add_argument("--src", default=str(DEFAULT_SRC))
    ap.add_argument("--ak-id", default="")
    ap.add_argument("--ak-secret", default="")
    ap.add_argument("--ak-id-file", default="")
    ap.add_argument("--ak-secret-file", default="")
    ap.add_argument("--include-site-config", action="store_true",
                    help="Also upload docs/net/site_config.json if present")
    ap.add_argument("--refresh-cdn-domain", default="",
                    help="Optional CDN domain (e.g. www.incimathcal.cn) to refresh HTML/updated URLs after upload")
    ap.add_argument("--force", action="store_true", help="Upload even if remote ETag matches")
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    ak_id = read_secret(args.ak_id, args.ak_id_file, "OSS_ACCESS_KEY_ID")
    ak_secret = read_secret(args.ak_secret, args.ak_secret_file, "OSS_ACCESS_KEY_SECRET")
    if not args.dry_run and (not ak_id or not ak_secret):
        raise SystemExit("Missing OSS credentials (provide --ak-id-file/--ak-secret-file or OSS_ACCESS_KEY_ID/OSS_ACCESS_KEY_SECRET)")

    src_dir = Path(args.src).resolve()
    prefix = args.prefix.strip("/")
    if prefix:
        prefix += "/"

    files = []
    for p in sorted(src_dir.rglob("*")):
        if not p.is_file():
            continue
        rel = p.relative_to(src_dir).as_posix()
        if rel in EXCLUDE_REL or rel.startswith(".") or "/." in rel:
            continue
        if "satellite" in rel.lower():
            continue
        if rel == "net/site_config.json" and not args.include_site_config:
            continue
        files.append((rel, p))

    uploaded = 0
    skipped = 0
    total_raw = 0
    total_wire = 0

    uploaded_keys = []
    for rel, p in files:
        raw = p.read_bytes()
        total_raw += len(raw)
        ext = p.suffix.lower()
        ctype = CONTENT_TYPES.get(ext, "application/octet-stream")
        cc = cache_control_for(rel)
        if ext in GZIP_EXTS and len(raw) >= 256:
            body = gzip.compress(raw, compresslevel=6, mtime=0)
            cenc = "gzip"
        else:
            body = raw
            cenc = ""
        total_wire += len(body)
        key = prefix + rel
        md5_hex = hashlib.md5(body).hexdigest().lower()

        if args.dry_run:
            print(f"[DRY] {key:48s} {len(raw)/1024:8.1f}KB -> {len(body)/1024:8.1f}KB  enc={cenc or 'identity':8s}  {ctype}")
            continue

        if not args.force:
            hdrs = head_object(args.bucket, args.endpoint, key, ak_id, ak_secret)
            if hdrs and hdrs.get("etag", "").strip('"').lower() == md5_hex and hdrs.get("content-encoding", "") == cenc:
                skipped += 1
                continue

        status, etag = put_object(args.bucket, args.endpoint, key, body, ctype, cc, cenc, ak_id, ak_secret)
        uploaded += 1
        uploaded_keys.append(key)
        print(f"[{status}] {key:48s} {len(raw)/1024:8.1f}KB -> {len(body)/1024:8.1f}KB  enc={cenc or 'identity':8s}  etag={etag[:8]}")

    print(
        f"OSS sync complete: bucket={args.bucket} ({args.endpoint}), files={len(files)}, "
        f"uploaded={uploaded}, unchanged={skipped}, raw={total_raw/1024/1024:.2f}MB, wire={total_wire/1024/1024:.2f}MB"
    )
    if args.refresh_cdn_domain:
        dom = args.refresh_cdn_domain.strip().rstrip("/")
        if not dom.startswith("http"):
            dom = "https://" + dom
        refresh_set = {f"{dom}/", f"{dom}/index.html", f"{dom}/construction.html", f"{dom}/trackmap.html"}
        for k in uploaded_keys:
            if not k.endswith(".pmtiles"):
                refresh_set.add(f"{dom}/{k}")
        urls = sorted(refresh_set)
        if args.dry_run:
            print(f"[DRY] CDN RefreshObjectCaches ({len(urls)} URLs): {urls[:5]}")
        else:
            res = refresh_cdn_urls(urls, ak_id, ak_secret)
            print(f"CDN RefreshObjectCaches submitted ({len(urls)} URLs): TaskId={res.get('RefreshTaskId')}")


if __name__ == "__main__":
    main()
