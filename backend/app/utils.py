import re


def normalize_email(value: str) -> str:
    return value.strip().lower()


def normalize_tag(value: str) -> str:
    """Normalize a tag into a lowercase slug (e.g. "Glass Cannon!" -> "glass-cannon")."""
    slug = re.sub(r"[\s_]+", "-", value.strip().lower())
    slug = re.sub(r"[^a-z0-9-]", "", slug)
    slug = re.sub(r"-+", "-", slug).strip("-")
    return slug
