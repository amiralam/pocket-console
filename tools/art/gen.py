#!/usr/bin/env python3
"""Generate one Sketchbook image with the Codex CLI's $imagegen skill.

    python3 tools/art/gen.py <out.png> <brief.txt | -> [--cast] [--ref FILE ...] [--dry-run]

The brief is parts 3-5 of STYLE_GUIDE.md section 8 (use case, subject, composition); pass a file or
`-` for stdin. This script adds everything else in the guide's order: the reference preamble (when
there are references), "Use $imagegen to generate this image.", the brief, the style block, and the
save line. The style block and preamble are read from STYLE_GUIDE.md, so the guide stays the only copy.

  --cast      add art/reference/cast-sheet.png (do this whenever a person is drawn)
  --ref FILE  add a reference image (repeatable): a game's bg.webp for its cover, a shipped bust, ...
  --dry-run   write <name>.prompt.txt and print it, don't call Codex (references that don't exist yet,
              such as the background a cover will use, are allowed)

<out.png> must be outside public/ (generate into a scratch folder, then process into public/). Next to
it the script writes <name>.prompt.txt (the exact prompt, for the archive) and <name>.log (Codex's
output). Running again with the same <out.png> keeps the earlier attempt: its image, prompt and log are
renamed to <name>.1.png, <name>.1.prompt.txt, <name>.1.log (then .2, ...) before the new run starts. Codex runs with <out.png>'s folder as its work dir; references are copied into refs/ there
as PNG, so Codex can open them. If Codex saves the image somewhere else, the newest PNG in
~/.codex/generated_images/<session id>/ is copied to <out.png>. Exits non-zero if no image came back.
"""
import argparse, re, shutil, subprocess, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
GUIDE = ROOT / 'STYLE_GUIDE.md'
PLACEHOLDER = '/abs/path/one.png /abs/path/two.png'


def fenced_after(text, heading):
    """The first ```text block after a heading line."""
    m = re.search(re.escape(heading) + r'.*?\n```text\n(.*?)\n```', text, re.S)
    if not m: sys.exit(f'gen.py: could not find the block under "{heading}" in {GUIDE}')
    return m.group(1).strip()


def parts():
    text = GUIDE.read_text()
    style = fenced_after(text, '### The style block (word for word)')
    pre = fenced_after(text, '### The reference preamble (word for word)')
    if PLACEHOLDER not in pre: sys.exit(f'gen.py: the reference preamble no longer contains "{PLACEHOLDER}"')
    return style, pre


def stage_refs(refs, work, dry):
    """Copy each reference into <work>/refs/ as PNG and return the absolute paths."""
    if not refs: return []
    d = work / 'refs'; d.mkdir(parents=True, exist_ok=True)
    out = []
    for r in refs:
        src = Path(r).expanduser().resolve()
        dst = d / (src.stem + '.png')
        if not src.is_file():
            if not dry: sys.exit(f'gen.py: reference not found: {r}')
            print(f'gen.py: note: {r} does not exist yet; the prompt uses the path it will be staged at', file=sys.stderr)
            out.append(str(dst)); continue
        if src.suffix.lower() == '.png': shutil.copyfile(src, dst)
        else:
            from PIL import Image
            Image.open(src).save(dst)
        out.append(str(dst))
    return out


def keep_attempt(out):
    """Rename an earlier attempt's image, prompt and log to the next free <name>.<n>.* so nothing is lost."""
    n = 1
    while out.with_suffix(f'.{n}.png').exists(): n += 1
    for ext in ('.png', '.prompt.txt', '.log'):
        f = out.with_suffix(ext)
        if f.exists(): f.rename(out.with_suffix(f'.{n}{ext}'))
    print(f'gen.py: kept the earlier attempt as {out.stem}.{n}.png', file=sys.stderr)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('out'); ap.add_argument('brief')
    ap.add_argument('--cast', action='store_true'); ap.add_argument('--ref', action='append', default=[])
    ap.add_argument('--dry-run', action='store_true'); ap.add_argument('--timeout', type=int, default=900)
    a = ap.parse_args()

    out = Path(a.out).expanduser().resolve()
    if out.suffix.lower() != '.png': sys.exit('gen.py: <out> must be a .png path')
    if (ROOT / 'public') in out.parents: sys.exit('gen.py: generate into a scratch folder, not public/ (process into public/ afterwards)')
    work = out.parent; work.mkdir(parents=True, exist_ok=True)
    brief = (sys.stdin.read() if a.brief == '-' else Path(a.brief).read_text()).strip()
    if not brief.startswith('Use case:'): print('gen.py: note: briefs in the guide start with "Use case:"', file=sys.stderr)

    style, pre = parts()
    refs = ([str(ROOT / 'art/reference/cast-sheet.png')] if a.cast else []) + a.ref
    paths = stage_refs(refs, work, a.dry_run)
    prompt = (pre.replace(PLACEHOLDER, ' '.join(paths)) + ' ' if paths else '') + \
        f'Use $imagegen to generate this image. {brief} {style} Save the result to {out} (copy the generated PNG there).'
    if not a.dry_run and out.exists(): keep_attempt(out)
    out.with_suffix('.prompt.txt').write_text(prompt + '\n')
    if a.dry_run:
        print(prompt); return

    if not shutil.which('codex'): sys.exit('gen.py: the codex CLI is not installed; stop rather than switch to another image tool')
    log = out.with_suffix('.log')
    with open(log, 'w') as f:
        try:
            code = subprocess.run(['codex', 'exec', '--skip-git-repo-check', '-s', 'workspace-write', '-C', str(work), prompt],
                                  stdin=subprocess.DEVNULL, stdout=f, stderr=subprocess.STDOUT, timeout=a.timeout).returncode
        except subprocess.TimeoutExpired:
            code = f'timeout after {a.timeout}s'  # the image may still have been saved; the fallback below looks
    if not (out.exists() and out.stat().st_size):
        m = re.search(r'session id:\s*(\S+)', log.read_text(errors='replace'))
        if m:
            pngs = sorted((Path.home() / '.codex/generated_images' / m.group(1)).glob('*.png'), key=lambda p: p.stat().st_mtime)
            if pngs: shutil.copyfile(pngs[-1], out)
    if out.exists() and out.stat().st_size:
        from PIL import Image
        im = Image.open(out); print(f'OK {out} {im.size[0]}x{im.size[1]} {im.mode}')
    else:
        sys.exit(f'FAIL {out.name}: no image came back (codex: {code}); see {log}')


if __name__ == '__main__':
    main()
