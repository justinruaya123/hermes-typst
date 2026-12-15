"""Snapshot-only Typst project context; no cloud access or implicit compilation."""
import hashlib
import json
import re
from copy import copy
from pathlib import Path, PurePosixPath
from tempfile import TemporaryDirectory

from . import guidance
from .snapshot import SKILL_PATH, TEXT, validate


# A lexical outline, not a Typst evaluator. Ignore comments and ordinary strings.
_SYMBOL = re.compile(
    r'//[^\n]*|/\*[\s\S]*?(?:\*/|\Z)|"[^"\n]*"|'
    r'(#(?:import|include)\s+"[^"\n]{1,400}"|#let\s+[\w-]+|'
    r'#bibliography\s*\(\s*"[^"\n]{1,400}"|^=+[ \t]+[^\n]{1,140}|<[\w.:-]+>)',
    re.MULTILINE,
)


def _guide_paths(files: dict[str, bytes]):
    return sorted(p for p in files if p == 'AGENTS.md' or SKILL_PATH.fullmatch(p))


def _text(data: bytes) -> str:
    if b'\0' in data:
        return ''
    try:
        return data.decode('utf-8-sig')
    except UnicodeDecodeError:
        return ''


def index(files: dict[str, bytes]) -> dict:
    """Return an outline for review, never implicit model context."""
    if files:
        validate(files)
    lines = []
    for path in sorted(files):
        if not path.lower().endswith('.typ'):
            continue
        symbols = []
        for match in _SYMBOL.finditer(_text(files[path])):
            if match[1]:
                symbols.append(' '.join(match[1].split())[:420])
                if len(symbols) == 48:
                    break
        lines.append(path + (': ' + ', '.join(symbols)[:1000] if symbols else ''))
    return {'summary': '\n'.join(lines)[:12000], 'guides': _guide_paths(files)}


_REFERENCE = re.compile(
    r'(?:^|(?<=[\s(]))@(?:(file|folder):(?:"([^"\r\n]{1,400})"|([^\s",;()!?]{1,400}?))|'
    r'(workspace|problems))(?=(?:(?<![/.])\.)?[,;!?)]{0,3}(?:\s|$))'
)
_COMMON = set('an and are as at be by can do does explain file find fix for from give how in is it '
              'me of on or please project review show that the this to use what where why with you'.split())


def _reference_file(path: str) -> bool:
    name = PurePosixPath(path.casefold())
    return name.suffix in TEXT and name.name not in {'agents.md', 'skill.md'}


def _words(text: str):
    return set(re.findall(r'\w{2,}', text.casefold()))


def _excerpt(text: str, terms: set[str]):
    """Keep the highest-overlap window, not always the start of a long file."""
    best = 0
    excerpt = text[:1000]
    if terms:
        for start in range(0, len(text), 900):
            window = text[start:start + 1000]
            score = len(terms & _words(window))
            if score > best:
                best, excerpt = score, window
                if best == len(terms):
                    break
    return best, excerpt


def resolve(files: dict[str, bytes], question: str, entry: str, problems: str = '') -> str:
    """Resolve explicit references only. Diagnostics are supplied by the caller."""
    names, folders = set(), set()
    workspace = False
    parts = []
    for token in _REFERENCE.finditer(question):
        if token[1] == 'file':
            names.add(token[2] or token[3])
        elif token[1] == 'folder':
            folders.add((token[2] or token[3]).removesuffix('/') + '/')
        elif token[4] == 'workspace':
            workspace = True
        elif problems.strip() and not parts:
            parts.append('[Compiler diagnostics]\n' + problems[:2000])
    if not files or not (workspace or names or folders):
        return ''.join(parts)

    validate(files)
    terms = _words(_REFERENCE.sub(' ', question)) - _COMMON
    candidates = []
    for path, data in files.items():
        explicit = path in names
        if not (explicit or path.startswith(tuple(folders)) or (workspace and (terms or path == entry))):
            continue
        if not _reference_file(path) or not (text := _text(data)):
            continue
        score, excerpt = _excerpt(text, terms)
        score += len(terms & _words(PurePosixPath(path).stem))
        if explicit or not terms or score:
            candidates.append((not explicit, -score, path != entry, path, excerpt))
    for _, _, _, path, excerpt in sorted(candidates):
        parts.append(f'[{path}]\n{excerpt}')
    return '\n\n'.join(parts)[:6000]


def _web_skills(guide: guidance.Guide, files: dict[str, bytes], paths: list[str]):
    """Use Guide's path-based quarantine and validation on disposable copies only."""
    if not paths or guidance._skills_cfg_get('project_discovery') is False:
        return {}, {}
    staged = copy(guide)
    skills, accepted = {}, {}
    with TemporaryDirectory() as folder:
        root = Path(folder).resolve()
        for number, path in enumerate(paths):
            name = PurePosixPath(path).parent.name
            data = files[path]
            if name in skills:
                continue
            # One clean root per skill: no sibling files or cached verdict for another version.
            skill_root = root / str(number) / name
            skill_root.mkdir(parents=True)
            (skill_root / 'SKILL.md').write_bytes(data)
            staged.items, staged.warnings = {}, []
            staged.discover(skill_root.parent, 'project')
            item = staged.items.get(name)
            text = _text(data)
            if not item or item['pin'] != guidance.digest(text):
                continue
            # YAML escapes can change what the model sees after the raw file scan.
            if guidance.scan_for_threats(item['description']):
                continue
            skills[name] = {**item, 'scope': 'web'}
            accepted[path] = text
    return skills, accepted


def apply_guides(guide: guidance.Guide, files: dict[str, bytes],
                 approved_digest: str | None = None) -> dict:
    """Preview validated guidance. Only a matching, explicit approval changes the guide."""
    # A reused Guide must never retain an overlay after revocation or a failed check.
    if hasattr(guide, '_web_base'):
        guide.text, guide.rule, guide.items, guide.pin = guide._web_base
        del guide._web_base
    files = files.copy()  # immutable bytes; scan, preview and hash the same snapshot
    if files:
        validate(files)
    paths = _guide_paths(files)
    skill_paths = [p for p in paths if p != 'AGENTS.md']
    if len(skill_paths) > 96 or sum(len(files[p]) for p in paths) > 76000:
        return {'digest': '', 'paths': paths, 'trusted': False,
                'preview': 'Guidance skipped: limit is 96 skills and 76,000 bytes.'}
    skills, eligible = _web_skills(guide, files, skill_paths)
    data = files.get('AGENTS.md', b'')
    if data:
        text = _text(data)
        if text.strip() and len(text) <= 20000 and not guidance.scan_for_threats(text):
            eligible['AGENTS.md'] = text

    # Include rejected paths and eligibility, so a change in policy also requires review.
    manifest = [(p, hashlib.sha256(files[p]).hexdigest(), p in eligible) for p in paths]
    digest = guidance.digest(json.dumps([guide.pin, manifest])) if paths else ''
    preview = '\n\n'.join(f'[{p}]\n{eligible.get(p, "Skipped: invalid, blocked or shadowed.")}' for p in paths)
    trusted = bool(eligible) and approved_digest == digest
    if trusted:
        guide._web_base = guide.text, guide.rule, guide.items, guide.pin
        if 'AGENTS.md' in eligible:
            guide.text = eligible['AGENTS.md']
            guide.rule = 'web:AGENTS.md'
        guide.items = {**guide.items, **skills}
        guide.pin = digest
    return {'digest': digest, 'paths': paths, 'preview': preview, 'trusted': trusted}
