#!/usr/bin/env python3
"""
Chrome/Edge용 update.xml (자동 업데이트 매니페스트)을 생성합니다.

사용법:
  python3 make_update_xml.py <extension_id> <version> <crx_download_url> <output_path>
"""
import sys

TEMPLATE = """<?xml version='1.0' encoding='UTF-8'?>
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='{ext_id}'>
    <updatecheck codebase='{crx_url}' version='{version}' />
  </app>
</gupdate>
"""

if __name__ == "__main__":
    if len(sys.argv) != 5:
        print(
            "사용법: python3 make_update_xml.py <extension_id> <version> <crx_url> <output_path>",
            file=sys.stderr,
        )
        sys.exit(1)

    ext_id, version, crx_url, output_path = sys.argv[1:5]
    xml = TEMPLATE.format(ext_id=ext_id, version=version, crx_url=crx_url)

    with open(output_path, "w", encoding="utf-8") as f:
        f.write(xml)

    print(f"update.xml written to {output_path}")
