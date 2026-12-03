'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Globe2, Lock } from 'lucide-react';
import { Dialog } from '@/components/ui/Dialog';
import { toast } from '@/components/ui/Toaster';
import { api } from '@/lib/apiClient';
import { MY_PLAYLISTS_KEY } from '@/hooks/useMyPlaylists';
import type { PlaylistSummary } from '@/lib/users';
import type { Track } from '@/lib/music/types';

interface Props {
  open: boolean;
  onClose: () => void;
  /** songs to put in the new playlist */
  tracks?: Track[];
  initialTitle?: string;
  navigate?: boolean;
}

export function VisibilityChoice({ isPublic, onChange }: { isPublic: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="choice-list" role="radiogroup" aria-label="Who can see this playlist">
      <button type="button" role="radio" aria-checked={isPublic} className="choice" data-on={isPublic} onClick={() => onChange(true)}>
        <span className="choice-icon"><Globe2 size={18} /></span>
        <span>
          <span className="t">Public</span>
          <br />
          <span className="s">Anyone can find it on your profile and listen</span>
        </span>
        <span className="radio" />
      </button>
      <button type="button" role="radio" aria-checked={!isPublic} className="choice" data-on={!isPublic} onClick={() => onChange(false)}>
        <span className="choice-icon"><Lock size={17} /></span>
        <span>
          <span className="t">Private</span>
          <br />
          <span className="s">Only you can see and play it</span>
        </span>
        <span className="radio" />
      </button>
    </div>
  );
}

export function CreatePlaylistDialog({ open, onClose, tracks = [], initialTitle = '', navigate = false }: Props) {
  const router = useRouter();
  const qc = useQueryClient();
  const [title, setTitle] = useState(initialTitle);
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const pl = await api<PlaylistSummary>('/api/playlists', {
        method: 'POST',
        body: { title: title.trim(), description: description.trim() || undefined, isPublic, tracks },
      });
      await qc.invalidateQueries({ queryKey: MY_PLAYLISTS_KEY });
      onClose();
      setTitle('');
      setDescription('');
      toast(tracks.length ? `Created “${pl.title}” with ${tracks.length} song${tracks.length > 1 ? 's' : ''}` : `Created “${pl.title}”`, 'success', {
        label: 'View',
        onClick: () => router.push(`/playlist/${pl.id}`),
      });
      if (navigate) router.push(`/playlist/${pl.id}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New playlist"
      footer={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={() => submit()} disabled={!title.trim() || busy}>
            {busy ? <span className="spinner" /> : 'Create'}
          </button>
        </>
      }
    >
      <form onSubmit={submit} style={{ display: 'contents' }}>
        <label className="field">
          <span className="field-label">Title <span className="counter">{title.length}/100</span></span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value.slice(0, 100))} placeholder="My playlist" maxLength={100} />
        </label>
        <label className="field">
          <span className="field-label">Description <span className="counter">{description.length}/300</span></span>
          <textarea className="input" value={description} onChange={(e) => setDescription(e.target.value.slice(0, 300))} placeholder="Add an optional description" rows={3} />
        </label>
        <div className="field">
          <span className="field-label">Visibility</span>
          <VisibilityChoice isPublic={isPublic} onChange={setIsPublic} />
        </div>
        {error && <p className="hint err">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
