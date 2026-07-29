#!/usr/bin/env python3
"""
.pem 개인키로부터 Chrome/Edge Extension ID를 계산합니다.
Chrome이 계산하는 방식과 동일: 공개키(DER)의 SHA-256 해시 앞 16바이트를 a-p로 매핑.

사용법:
  python3 get_ext_id.py path/to/key.pem
"""
import sys
import hashlib
import subprocess


def get_public_key_der(pem_path: str) -> bytes:
    result = subprocess.run(
        ["openssl", "rsa", "-in", pem_path, "-pubout", "-outform", "DER"],
        capture_output=True,
        check=True,
    )
    return result.stdout


def compute_extension_id(pubkey_der: bytes) -> str:
    digest = hashlib.sha256(pubkey_der).digest()
    id_chars = []
    for byte in digest[:16]:
        id_chars.append(chr(ord('a') + (byte >> 4)))
        id_chars.append(chr(ord('a') + (byte & 0x0F)))
    return "".join(id_chars)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        print("사용법: python3 get_ext_id.py path/to/key.pem", file=sys.stderr)
        sys.exit(1)

    pem_path = sys.argv[1]
    pubkey_der = get_public_key_der(pem_path)
    ext_id = compute_extension_id(pubkey_der)
    print(ext_id)
