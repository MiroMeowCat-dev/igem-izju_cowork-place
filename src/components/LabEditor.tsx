"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { useEffect, useRef, type ReactNode } from "react";

export function LabEditor({ titleField, onReady, onChange, content, placeholder = "记录实验条件、观察结果与下一步计划…", images = [] }: { titleField?: ReactNode; onReady?: (editor: import("@tiptap/react").Editor) => void; onChange: (value: { content: unknown; plainText: string }) => void; content?: unknown; placeholder?: string; images?: { name: string; url: string }[] }) {
  const onChangeRef = useRef(onChange);
  useEffect(() => { onChangeRef.current = onChange; }, [onChange]);
  const initialContent = typeof content === "string" ? content : content && typeof content === "object" ? content as object : `<p>${placeholder}</p>`;
  const editor = useEditor({
    extensions: [StarterKit],
    content: initialContent,
    immediatelyRender: false,
    onCreate: ({editor})=>onReady?.(editor),
    onUpdate: ({ editor: current }) => onChangeRef.current({ content: current.getJSON(), plainText: current.getText() }),
  });
  const insertImage = (url: string, name = "图片") => {
    if (url) editor?.chain().focus().insertContent(`![${name}](${url})`).run();
  };
  return <div className="editor-wrap"><div className="editor-toolbar"><button type="button" onClick={() => editor?.chain().focus().toggleBold().run()}>B</button><button type="button" onClick={() => editor?.chain().focus().toggleItalic().run()}><i>I</i></button><button type="button" onClick={() => editor?.chain().focus().toggleBulletList().run()}>≡</button><button type="button" onClick={() => editor?.chain().focus().toggleOrderedList().run()}>1.</button><select aria-label="正文与标题" value="" onChange={e=>{
    const level=Number(e.target.value);
    if(level)editor?.chain().focus().setHeading({level:level as 1|2|3}).run();
    else editor?.chain().focus().setParagraph().run();
  }}><option value="" disabled>段落样式</option><option value="0">正文</option><option value="1">标题 1</option><option value="2">标题 2</option><option value="3">标题 3</option></select><button type="button" onClick={() => editor?.chain().focus().toggleBlockquote().run()}>❝</button><button type="button" onClick={() => editor?.chain().focus().toggleCodeBlock().run()}>代码块</button><button type="button" onClick={() => insertImage(window.prompt("图片链接（https://…）")?.trim() ?? "")}>图片链接</button>{images.length > 0 && <select aria-label="插入云盘图片" value="" onChange={(event) => { const image = images.find((item) => item.url === event.target.value); if (image) insertImage(image.url, image.name); }}><option value="">云盘图片…</option>{images.map((image) => <option key={image.url} value={image.url}>{image.name}</option>)}</select>}<button type="button" onClick={() => editor?.chain().focus().undo().run()}>↶</button><button type="button" onClick={() => editor?.chain().focus().redo().run()}>↷</button></div>{titleField}<EditorContent editor={editor} className="lab-editor" /></div>;
}


