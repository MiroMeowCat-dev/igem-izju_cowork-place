"use client";

import { WorkspaceHeading } from "@/components/WorkspaceHeading";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Download, FileCode2, FileImage, FileSpreadsheet, FileText, Folder, FolderInput, FolderPlus, Grid, HardDrive, Link2, List, Search, Trash2, Upload } from "lucide-react";
import type { DriveFile, GroupId } from "@/lib/types";
import { DIVISIONS, dateLabel, downloadHref, fileSize, groupFullName, groupName, type WorkspaceProps } from "./shared";

function normalizePath(p: string) {
  return p.replace(/\\/g, "/").split("/").filter(Boolean).join("/");
}

function fileIcon(file: DriveFile) {
  if (file.mimeType.startsWith("image/")) return <FileImage size={18} />;
  if (file.name.endsWith(".csv") || file.name.endsWith(".xlsx")) return <FileSpreadsheet size={18} />;
  if (file.name.endsWith(".json") || file.name.endsWith(".py") || file.name.endsWith(".ts") || file.name.endsWith(".dna")) return <FileCode2 size={18} />;
  return <FileText size={18} />;
}

function isTextPreviewable(file: DriveFile) {
  return file.mimeType.startsWith("text/") || /\.(txt|csv|md|json|log|fasta|gb|py)$/i.test(file.name);
}

export function DriveWorkspace({ state, request, notify }: WorkspaceProps) {
  const isAdmin = state.currentUser.role === "admin";
  const defaultGroup: GroupId = state.currentUser.group ?? "wetlab";
  const [activeGroup, setActiveGroup] = useState<GroupId>(defaultGroup);
  const [currentPath, setCurrentPath] = useState("");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [search, setSearch] = useState("");
  const [dragging, setDragging] = useState(false);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [busy, setBusy] = useState(false);
  const [nodeId, setNodeId] = useState(state.canvasNodes[0]?.id ?? "");
  const [docId, setDocId] = useState(state.docs[0]?.id ?? "");
  const [linkMenuFileId, setLinkMenuFileId] = useState<string | null>(null);
  const [previewFile, setPreviewFile] = useState<DriveFile | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [movingFile, setMovingFile] = useState<DriveFile | null>(null);
  const [moveTarget, setMoveTarget] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // 切换身份时自动回到该成员所属的先天隐藏分组根目录
  useEffect(() => {
    const nextGroup = state.currentUser.group ?? "wetlab";
    setActiveGroup(nextGroup);
    setCurrentPath("");
    setSearch("");
  }, [state.currentUser.id, state.currentUser.group]);

  // 汇总当前分组下的所有文件夹路径（包括空文件夹和文件隐含的多级父目录）
  const allFolderPaths = useMemo(() => {
    const set = new Set<string>();
    const addWithParents = (raw: string) => {
      const clean = normalizePath(raw);
      if (!clean) return;
      const parts = clean.split("/");
      for (let i = 1; i <= parts.length; i += 1) {
        set.add(parts.slice(0, i).join("/"));
      }
    };
    (state.driveFolders ?? []).filter((f) => f.group === activeGroup).forEach((f) => addWithParents(f.path));
    state.files.filter((f) => f.group === activeGroup).forEach((f) => addWithParents(f.folder));
    return [...set].sort();
  }, [state.driveFolders, state.files, activeGroup]);

  const groupFiles = useMemo(() => state.files.filter((f) => f.group === activeGroup), [state.files, activeGroup]);

  // 当前目录下的直接子文件夹
  const childFolders = useMemo(() => {
    if (search.trim()) return [];
    const prefix = currentPath ? `${currentPath}/` : "";
    const direct = new Set<string>();
    for (const full of allFolderPaths) {
      if (!currentPath) {
        direct.add(full.split("/")[0]);
      } else if (full.startsWith(prefix)) {
        const rest = full.slice(prefix.length);
        if (rest) direct.add(rest.split("/")[0]);
      }
    }
    return [...direct].sort().map((name) => ({
      name,
      fullPath: currentPath ? `${currentPath}/${name}` : name,
      count: groupFiles.filter((f) => {
        const norm = normalizePath(f.folder);
        const target = currentPath ? `${currentPath}/${name}` : name;
        return norm === target || norm.startsWith(`${target}/`);
      }).length,
    }));
  }, [allFolderPaths, currentPath, groupFiles, search]);

  // 当前目录下的文件（搜索时在当前分组全目录检索）
  const visibleFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return groupFiles.filter((f) => f.name.toLowerCase().includes(q) || f.folder.toLowerCase().includes(q));
    }
    return groupFiles.filter((f) => normalizePath(f.folder) === currentPath);
  }, [groupFiles, currentPath, search]);

  const breadcrumbs = currentPath ? currentPath.split("/") : [];

  const uploadFiles = async (fileList: FileList | File[]) => {
    const items = Array.from(fileList);
    if (!items.length) return;
    setBusy(true);
    try {
      for (const item of items) {
        const form = new FormData();
        form.set("file", item);
        form.set("folder", currentPath);
        form.set("group", activeGroup);
        await request("/api/drive/upload", "POST", form);
      }
      notify(items.length === 1 ? `已上传「${items[0].name}」` : `已上传 ${items.length} 个文件到当前目录`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "上传失败");
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const createFolder = async () => {
    const clean = newFolderName.replace(/[\\/]/g, "").trim();
    if (!clean) return;
    const fullPath = currentPath ? `${currentPath}/${clean}` : clean;
    setBusy(true);
    try {
      await request("/api/drive", "POST", { group: activeGroup, path: fullPath });
      setNewFolderName("");
      setCreatingFolder(false);
      notify(`已创建文件夹「${clean}」`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "创建失败");
    } finally {
      setBusy(false);
    }
  };

  const openPreview = async (file: DriveFile) => {
    setPreviewFile(file);
    setPreviewText(null);
    if (isTextPreviewable(file)) {
      try {
        const res = await fetch(downloadHref(file.id));
        if (res.ok) setPreviewText(await res.text());
      } catch {
        setPreviewText("无法加载文本预览，请直接下载查看。");
      }
    }
  };

  const mountToCanvas = async (fileId: string) => {
    const node = state.canvasNodes.find((item) => item.id === nodeId);
    if (!node) return notify("请选择目标画布节点");
    try {
      await request("/api/canvas", "PATCH", { nodeId: node.id, data: { linkedFileIds: [...new Set([...node.data.linkedFileIds, fileId])] } });
      setLinkMenuFileId(null);
      notify(`已挂载到画布「${node.data.title}」`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "挂载失败");
    }
  };

  const referenceToDoc = async (fileId: string) => {
    const doc = state.docs.find((item) => item.id === docId);
    if (!doc) return notify("请选择目标文档");
    try {
      await request("/api/docs", "PUT", { id: doc.id, linkedFileIds: [...new Set([...doc.linkedFileIds, fileId])] });
      setLinkMenuFileId(null);
      notify(`已引用到文档「${doc.title}」`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "引用失败");
    }
  };

  const removeFile = async (file: DriveFile) => {
    if (!window.confirm(`删除「${file.name}」？画布和文档中的关联引用也会同步移除。`)) return;
    try {
      await request("/api/drive", "DELETE", { id: file.id });
      if (previewFile?.id === file.id) setPreviewFile(null);
      notify("文件已删除");
    } catch (error) {
      notify(error instanceof Error ? error.message : "删除失败");
    }
  };

  const moveFile = async () => {
    if (!movingFile) return;
    try {
      await request("/api/drive", "PATCH", { id: movingFile.id, folder: moveTarget });
      setMovingFile(null);
      notify("文件已移动");
    } catch (error) { notify(error instanceof Error ? error.message : "移动失败"); }
  };

  const removeFolder = async (folderPath: string) => {
    if (!window.confirm(`删除空文件夹「${folderPath}」？`)) return;
    try {
      await request("/api/drive", "DELETE", { deleteFolder: { group: activeGroup, path: folderPath } });
      notify("文件夹已删除");
    } catch (error) { notify(error instanceof Error ? error.message : "删除文件夹失败"); }
  };

  const goParent = () => {
    if (!currentPath) return;
    const parts = currentPath.split("/");
    parts.pop();
    setCurrentPath(parts.join("/"));
  };

  const otherGroups = state.groups.filter((g) => g.id !== defaultGroup);

  return (
    <div className="module-content">
      <div className="module-heading">
        <div>
          <WorkspaceHeading page="drive"/>
          <p>按分组独立根目录管理文件，支持多级文件夹、拖拽上传、预览与一键引用。</p>
        </div>
        <div className="toolbar">
          <button className="glass-button" onClick={() => setCreatingFolder((v) => !v)}>
            <FolderPlus size={15} /> 新建文件夹
          </button>
          <button className="glass-button primary-button" disabled={busy} onClick={() => fileInputRef.current?.click()}>
            <Upload size={15} /> {busy ? "上传中…" : "上传到此目录"}
          </button>
          <input ref={fileInputRef} type="file" multiple hidden onChange={(e) => e.target.files && uploadFiles(e.target.files)} />
        </div>
      </div>

      <div className="finder-layout">
        {/* 左侧类似 macOS Finder / Windows 资源管理器目录树 */}
        <aside className="finder-sidebar glass-surface">
          <div className="finder-section-title">
            {isAdmin ? "各组文件分区" : "我的小组空间"}
          </div>
          {isAdmin ? (
            <div className="finder-drives">
              {DIVISIONS.map((div) => (
                <div key={div.id} style={{ marginBottom: 6 }}>
                  <div className="finder-section-title" style={{ paddingBottom: 4 }}>{div.name}</div>
                  {state.groups.filter((g) => g.division === div.id).map((g) => (
                    <button
                      key={g.id}
                      className={`finder-drive-item ${activeGroup === g.id && currentPath === "" ? "active" : activeGroup === g.id ? "current-group" : ""}`}
                      onClick={() => { setActiveGroup(g.id); setCurrentPath(""); setSearch(""); }}
                    >
                      <HardDrive size={14} style={{ color: g.color }} />
                      <span>{g.name}</span>
                      <small className="mono">{state.files.filter((f) => f.group === g.id).length}</small>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ) : (
            <>
              <button
                className={`finder-drive-item ${activeGroup === defaultGroup && currentPath === "" ? "active" : activeGroup === defaultGroup ? "current-group" : ""}`}
                onClick={() => { setActiveGroup(defaultGroup); setCurrentPath(""); setSearch(""); }}
              >
                <HardDrive size={14} style={{ color: state.groups.find((g) => g.id === defaultGroup)?.color }} />
                <span>{groupFullName(state, defaultGroup)}（默认）</span>
                <small className="mono">{state.files.filter((f) => f.group === defaultGroup).length}</small>
              </button>
              <details className="finder-other-groups">
                <summary>查看其他组共享文件</summary>
                <div className="finder-drives">
                  {otherGroups.map((g) => (
                    <button
                      key={g.id}
                      className={`finder-drive-item ${activeGroup === g.id ? "current-group" : ""}`}
                      onClick={() => { setActiveGroup(g.id); setCurrentPath(""); setSearch(""); }}
                    >
                      <HardDrive size={13} style={{ color: g.color }} />
                      <span>{groupFullName(state, g.id)}</span>
                      <small className="mono">{state.files.filter((f) => f.group === g.id).length}</small>
                    </button>
                  ))}
                </div>
              </details>
            </>
          )}

          <div className="finder-section-title" style={{ marginTop: 18 }}>
            {groupName(state, activeGroup)} · 目录树
          </div>
          <div className="finder-tree">
            <button className={`finder-tree-node ${currentPath === "" ? "active" : ""}`} onClick={() => { setCurrentPath(""); setSearch(""); }}>
              <Folder size={14} /> <span>/ 根目录</span>
            </button>
            {allFolderPaths.map((fullPath) => {
              const depth = fullPath.split("/").length - 1;
              const name = fullPath.split("/").pop() ?? fullPath;
              return (
                <button
                  key={fullPath}
                  style={{ paddingLeft: 14 + depth * 14 }}
                  className={`finder-tree-node ${currentPath === fullPath ? "active" : ""}`}
                  onClick={() => { setCurrentPath(fullPath); setSearch(""); }}
                >
                  <Folder size={14} /> <span>{name}</span>
                </button>
              );
            })}
            {!allFolderPaths.length && <p className="finder-empty-hint">暂无子文件夹</p>}
          </div>
        </aside>

        {/* 右侧主文件浏览与拖拽上传区 */}
        <section
          className={`finder-main glass-surface ${dragging ? "dragging" : ""}`}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={(e) => { if (e.currentTarget === e.target) setDragging(false); }}
          onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files?.length) uploadFiles(e.dataTransfer.files); }}
        >
          {/* 面包屑路径与工具条 */}
          <div className="finder-bar">
            <div className="finder-breadcrumbs">
              <button className="finder-up" disabled={!currentPath} onClick={goParent} title="返回上一级">
                <ArrowLeft size={14} />
              </button>
              <button className={!currentPath ? "crumb active" : "crumb"} onClick={() => { setCurrentPath(""); setSearch(""); }}>
                {groupName(state, activeGroup)}
              </button>
              {breadcrumbs.map((part, idx) => {
                const path = breadcrumbs.slice(0, idx + 1).join("/");
                const isLast = idx === breadcrumbs.length - 1;
                return (
                  <span key={path} className="crumb-wrap">
                    <ChevronRight size={13} />
                    <button className={isLast ? "crumb active" : "crumb"} onClick={() => { setCurrentPath(path); setSearch(""); }}>
                      {part}
                    </button>
                  </span>
                );
              })}
            </div>

            <div className="finder-controls">
              <div className="finder-search">
                <Search size={13} />
                <input placeholder={`在${groupName(state, activeGroup)}中搜索…`} value={search} onChange={(e) => setSearch(e.target.value)} />
              </div>
              <div className="segmented">
                <button className={viewMode === "grid" ? "active" : ""} onClick={() => setViewMode("grid")} title="图标视图"><Grid size={14} /></button>
                <button className={viewMode === "list" ? "active" : ""} onClick={() => setViewMode("list")} title="列表视图"><List size={14} /></button>
              </div>
            </div>
          </div>

          {/* 新建文件夹行内输入 */}
          {creatingFolder && (
            <div className="finder-new-folder">
              <FolderPlus size={15} />
              <input
                autoFocus
                placeholder={`在「${currentPath || groupName(state, activeGroup) + " 根目录"}」下新建文件夹…`}
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") createFolder(); if (e.key === "Escape") setCreatingFolder(false); }}
              />
              <button className="glass-button primary-button" disabled={busy || !newFolderName.trim()} onClick={createFolder}>创建</button>
              <button className="glass-button" onClick={() => setCreatingFolder(false)}>取消</button>
            </div>
          )}

          {/* 拖拽提示蒙层 */}
          {dragging && (
            <div className="finder-drop-overlay">
              <Upload size={28} />
              <strong>松开鼠标，立即上传到「{groupName(state, activeGroup)}{currentPath ? ` / ${currentPath}` : ""}」</strong>
            </div>
          )}

          {/* 图标网格视图 / 详细列表视图 */}
          {viewMode === "grid" ? (
            <div className="finder-grid">
              {childFolders.map((folder) => (
                <div key={folder.fullPath} className="finder-card folder-card">
                <button onClick={() => setCurrentPath(folder.fullPath)}>
                  <div className="finder-card-icon folder-icon"><Folder size={28} /></div>
                  <strong className="finder-card-name">{folder.name}</strong>
                  <small className="mono">{folder.count} 个文件</small>
                </button>
                {folder.count === 0 && <button className="danger-icon" title="删除空文件夹" onClick={() => void removeFolder(folder.fullPath)}><Trash2 size={13} /></button>}
                </div>
              ))}
              {visibleFiles.map((file) => (
                <article key={file.id} className="finder-card file-card">
                  <button className="finder-card-body" onClick={() => openPreview(file)}>
                    <div className="finder-card-icon">{fileIcon(file)}</div>
                    <strong className="finder-card-name" title={file.name}>{file.name}</strong>
                    <small className="mono">{fileSize(file.size)} · {dateLabel(file.createdAt)}</small>
                  </button>
                  <div className="finder-card-actions">
                    <a href={downloadHref(file.id)} title="下载"><Download size={13} /></a>
                    <button title="移动" aria-label={`移动${file.name}`} onClick={() => { setMovingFile(file); setMoveTarget(normalizePath(file.folder)); }}><FolderInput size={13} /></button>
                    <button title="引用到画布或文档" onClick={() => setLinkMenuFileId(linkMenuFileId === file.id ? null : file.id)}><Link2 size={13} /></button>
                    <button className="danger-icon" title="删除" onClick={() => removeFile(file)}><Trash2 size={13} /></button>
                  </div>
                </article>
              ))}
              {!childFolders.length && !visibleFiles.length && (
                <div className="finder-empty-drop" onClick={() => fileInputRef.current?.click()}>
                  <Upload size={22} />
                  <strong>当前文件夹为空</strong>
                  <p>把电脑文件直接拖到这里，或点击上传到此目录</p>
                </div>
              )}
            </div>
          ) : (
            <div className="data-table-wrap finder-table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>名称</th><th>大小</th><th>上传人</th><th>时间</th><th>操作</th></tr>
                </thead>
                <tbody>
                  {childFolders.map((folder) => (
                    <tr key={folder.fullPath} className="folder-row" onClick={() => setCurrentPath(folder.fullPath)}>
                      <td><strong className="name-with-icon"><Folder size={15} className="folder-inline-icon" /> {folder.name}</strong></td>
                      <td className="mono">{folder.count} 项</td>
                      <td>—</td>
                      <td>—</td>
                      <td><button className="text-button">打开 →</button>{folder.count === 0 && <button className="danger-icon" title="删除空文件夹" onClick={(event) => { event.stopPropagation(); void removeFolder(folder.fullPath); }}><Trash2 size={13} /></button>}</td>
                    </tr>
                  ))}
                  {visibleFiles.map((file) => (
                    <tr key={file.id}>
                      <td>
                        <button className="name-with-icon file-name-btn" onClick={() => openPreview(file)}>
                          {fileIcon(file)} <span>{file.name}</span>
                          {search.trim() && file.folder && <em className="path-badge">{file.folder}</em>}
                        </button>
                      </td>
                      <td className="mono">{fileSize(file.size)}</td>
                      <td>{state.users.find((u) => u.id === file.uploaderId)?.name ?? file.uploaderId}</td>
                      <td className="mono">{dateLabel(file.createdAt)}</td>
                      <td>
                        <div className="row-actions">
                          <a href={downloadHref(file.id)}>下载</a>
                          <button onClick={() => openPreview(file)}>预览</button>
                          <button onClick={() => { setMovingFile(file); setMoveTarget(normalizePath(file.folder)); }}>移动</button>
                          <button onClick={() => setLinkMenuFileId(file.id)}>引用</button>
                          <button className="danger-text" onClick={() => removeFile(file)}>删除</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!childFolders.length && !visibleFiles.length && (
                <p className="empty-state">当前目录暂无文件，直接把文件拖入窗口即可上传。</p>
              )}
            </div>
          )}
        </section>
      </div>

      {/* 挂载到画布 / 引用到文档 弹窗 */}
      {movingFile && <div className="modal-scrim" onClick={() => setMovingFile(null)}><div className="glass-modal" onClick={(event) => event.stopPropagation()}><div className="modal-heading"><h2>移动「{movingFile.name}」</h2><button className="icon-close" onClick={() => setMovingFile(null)}>×</button></div><label>目标文件夹<select value={moveTarget} onChange={(event) => setMoveTarget(event.target.value)}><option value="">/ 根目录</option>{allFolderPaths.map((folder) => <option key={folder} value={folder}>{folder}</option>)}</select></label><div className="modal-footer"><button className="glass-button" onClick={() => setMovingFile(null)}>取消</button><button className="glass-button primary-button" disabled={moveTarget === normalizePath(movingFile.folder)} onClick={() => void moveFile()}>移动</button></div></div></div>}
      {linkMenuFileId && (() => {
        const targetFile = state.files.find((f) => f.id === linkMenuFileId);
        if (!targetFile) return null;
        return (
          <div className="modal-scrim" onClick={() => setLinkMenuFileId(null)}>
            <div className="glass-modal" onClick={(e) => e.stopPropagation()}>
              <div className="modal-heading">
                <div><span className="section-index">REFERENCE FILE</span><h2>引用「{targetFile.name}」</h2></div>
                <button className="icon-close" onClick={() => setLinkMenuFileId(null)}>×</button>
              </div>
              <div className="link-modal-row">
                <label>挂载到思维画布节点
                  <select value={nodeId} onChange={(e) => setNodeId(e.target.value)}>
                    {state.canvasNodes.map((n) => <option key={n.id} value={n.id}>{n.data.title}</option>)}
                  </select>
                </label>
                <button className="glass-button primary-button" onClick={() => mountToCanvas(targetFile.id)}>挂载到画布</button>
              </div>
              <div className="link-modal-row">
                <label>引用到共享文档
                  <select value={docId} onChange={(e) => setDocId(e.target.value)}>
                    {state.docs.map((d) => <option key={d.id} value={d.id}>{d.title}</option>)}
                  </select>
                </label>
                <button className="glass-button primary-button" onClick={() => referenceToDoc(targetFile.id)}>引用到文档</button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 多格式在线预览弹窗（图片 / PDF / 文本 CSV MD JSON） */}
      {previewFile && (
        <div className="modal-scrim" onClick={() => setPreviewFile(null)}>
          <div className="glass-modal preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-heading">
              <div>
                <span className="section-index">{groupName(state, previewFile.group)}{previewFile.folder ? ` / ${previewFile.folder}` : ""}</span>
                <h2>{previewFile.name}</h2>
              </div>
              <button className="icon-close" onClick={() => setPreviewFile(null)}>×</button>
            </div>
            <div className="preview-stage">
              {previewFile.mimeType.startsWith("image/") ? (
                <img src={downloadHref(previewFile.id)} alt={previewFile.name} className="preview-img" />
              ) : previewFile.mimeType === "application/pdf" ? (
                <iframe src={downloadHref(previewFile.id)} title={previewFile.name} className="preview-pdf" />
              ) : isTextPreviewable(previewFile) ? (
                <pre className="preview-text mono">{previewText ?? "正在加载预览…"}</pre>
              ) : (
                <div className="preview-fallback">
                  <p>该格式暂不支持网页直览，可直接下载到本地打开。</p>
                </div>
              )}
            </div>
            <div className="modal-footer">
              <span className="mono">{fileSize(previewFile.size)} · {dateLabel(previewFile.createdAt)}</span>
              <div className="row-actions">
                <button className="glass-button" onClick={() => { setLinkMenuFileId(previewFile.id); setPreviewFile(null); }}>引用到画布/文档</button>
                <a className="glass-button primary-button" href={downloadHref(previewFile.id)}>下载原文件 ↓</a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
