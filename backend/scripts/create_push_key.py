"""Sinh khóa ký thông báo đẩy, in ra dòng để dán vào tệp môi trường của API và sweeper.

    cd backend && python -m scripts.create_push_key
"""
from base64 import urlsafe_b64encode

from cryptography.hazmat.primitives.asymmetric import ec


def create_key() -> str:
    number = ec.generate_private_key(ec.SECP256R1()).private_numbers().private_value
    return urlsafe_b64encode(number.to_bytes(32, "big")).rstrip(b"=").decode()


if __name__ == "__main__":
    print(f"WEB_PUSH_PRIVATE_KEY={create_key()}")
