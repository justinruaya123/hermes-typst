"""Only user-checked, bounded Typst snapshot sources are eligible for proposals."""
import json,re
from .assistant import UserError,bounded


def sources(files,targets):
    if not isinstance(targets,list) or not 1<=len(targets)<=8:raise UserError('Check one to eight Typst files.')
    selected={}
    for name in targets:
        if not isinstance(name,str) or not name.endswith('.typ') or name in selected or name not in files:raise UserError('Check unique .typ files only.')
        src=bounded(files[name].decode('utf8'),12000)
        if not src.strip():raise UserError('Choose a nonempty source.')
        selected[name]=src
    return bounded(json.dumps(selected,ensure_ascii=False),12000)


def edits(answer,files,targets):
    sources(files,targets)
    try:rows=json.loads(re.sub(r'^```(?:json)?\s*\n([\s\S]*?)\n```$',r'\1',answer.strip()))
    except ValueError:raise UserError('Expected a JSON change list. Nothing was staged.') from None
    if not isinstance(rows,list) or not 1<=len(rows)<=len(targets):raise UserError('Invalid file change count.')
    result=[];seen=set()
    for item in rows:
        if not isinstance(item,dict) or set(item)!={'target','replacement'}:raise UserError('Unexpected change format.')
        key=bounded(item['target'],400);replacement=bounded(item['replacement'],16000)
        if key not in targets or key in seen or not replacement.strip():raise UserError('Unexpected, duplicate or empty target.')
        seen.add(key);old=files[key].decode('utf8')
        if old!=replacement:result.append(dict(target=key,source=old,replacement=replacement))
    return result
