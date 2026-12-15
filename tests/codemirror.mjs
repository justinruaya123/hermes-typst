import {EditorView,Decoration, lineNumbers, keymap} from '@codemirror/view';
import {history,historyKeymap,undo} from '@codemirror/commands';
import {EditorState,StateEffect} from '@codemirror/state';
const main=document.querySelector('main'),doc=main.textContent;
main.parentElement.className='';main.contentEditable='false';main.replaceChildren();
const host=document.createElement('section');host.dataset.filePath='notes.typ';main.replaceWith(host);
const changes=[];
const extensions=[history(),lineNumbers(),keymap.of(historyKeymap),EditorView.updateListener.of(update=>{
 for(const tr of update.transactions)if(tr.docChanged)changes.push([tr.newDoc.toString(),tr.isUserEvent('input.hermes')]);
})];
const view=new EditorView({parent:host,state:EditorState.create({doc,extensions})});
window.editorTest={view,changes,redraw(){view.dispatch({effects: StateEffect.reconfigure.of([...extensions,EditorView.decorations.of(Decoration.set([Decoration.mark({class:'token'}).range(25,33)]))])})},undo:()=>undo(view),text:()=>view.state.doc.toString(),select(a,b){view.focus();view.dispatch({selection:{anchor:a,head:b}})},remote(){view.dispatch({changes:{from:0,insert:'// coauthor\n'}})}};