'use client';

import { memo, useCallback, useEffect, useRef, useState, DragEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogPortal, DialogTitle } from '@/components/ui/dialog';
import { DeleteConfirmDialog } from '@/components/DeleteConfirmDialog';
import { Upload, X, Plus, Trash2, RefreshCw, Maximize2, Minimize2, FileArchive, Loader2 } from 'lucide-react';
import Image from 'next/image';
import { TagPicker } from '@/components/TagPicker';
import { notify } from '@/lib/notify';
import { useUploadProgress } from '@/providers/UploadProgressProvider';
import { uploadImages, syncDriveImages } from '@/lib/uploadService';
import { isZipFile, extractImagesFromZip, ZipExtractProgress } from '@/lib/zipHelper';
import { cn, extractDriveImageId, getOptimizedImageUrl, sanitizeFileName } from '@/lib/utils';

export interface ChapterImage {
  id: string;
  isNew: boolean;
  url: string; // the existing url or the preview url
  file?: File; // only present if isNew is true
}

interface ChapterShare {
  email?: string;
  userId?: string;
  role?: string;
  addedAt?: string;
}

type FileWithSkipCompression = File & { skipCompression?: boolean };

interface Chapter {
  _id?: string;
  title: string;
  chapterNumber: number;
  content: string;
  images: string[];
  translator?: string;
  accessType?: 'inherit' | 'restricted' | 'public';
  sharedWith?: ChapterShare[];
}


interface Post {
  _id: string;
  title: string;
  description?: string;
  tags?: string[];
  content?: string;
  images: string[];
  chapters?: Chapter[];
  author: string;
  translator?: string;
  updatedAt?: string | Date;
}

interface EditPostFormProps {
  post: Post;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPostUpdated: (updatedPost?: UpdatedPostPayload | null) => void;
  availableTags?: string[];
}

export interface UpdatedPostPayload {
  _id?: string;
  title?: string;
  description?: string;
  tags?: string[];
  author?: string;
  translator?: string;
  accessType?: 'restricted' | 'public';
  updatedAt?: string;
  chapterCount?: number;
  chapters?: Chapter[];
  images?: string[];
}

interface PostDetailsResponse {
  content?: string;
  images?: string[];
  chapters?: Chapter[];
  translator?: string;
  updatedAt?: string;
}

const toIsoString = (value?: string | Date): string | undefined => {
  if (typeof value === 'string' && value.trim()) return value;
  if (value instanceof Date && !Number.isNaN(value.getTime())) return value.toISOString();
  return undefined;
};

interface ChapterEditState {
  _id?: string;
  title: string;
  chapterNumber: number;
  content: string;
  images: ChapterImage[];
  translator?: string;
  accessType?: 'inherit' | 'restricted' | 'public';
  sharedWith?: ChapterShare[];
}


const generateId = () => Math.random().toString(36).substring(2, 9);
const INITIAL_IMAGE_RENDER_COUNT = 12;
const IMAGE_RENDER_BATCH_SIZE = 18;
const IMAGE_RENDER_BATCH_DELAY_MS = 28;
const EMPTY_CHAPTER: ChapterEditState = {
  title: '',
  chapterNumber: 1,
  content: '',
  images: [],
};

interface ChapterImageGridProps {
  images: ChapterImage[];
  visibleLimit: number;
  expanded?: boolean;
  isSubmitting: boolean;
  draggedImageId: string | null;
  dragOverImageId: string | null;
  dragOverPosition: 'before' | 'after' | null;
  onDragStart: (e: DragEvent<HTMLDivElement>, id: string) => void;
  onDragOver: (e: DragEvent<HTMLDivElement>, id: string) => void;
  onDragLeave: (e: DragEvent<HTMLDivElement>, id: string) => void;
  onDrop: (e: DragEvent<HTMLDivElement>, id: string) => void;
  onDragEnd: () => void;
  onRemoveImage: (id: string) => void;
}

const ChapterImageGrid = memo(function ChapterImageGrid({
  images,
  visibleLimit,
  expanded = false,
  isSubmitting,
  draggedImageId,
  dragOverImageId,
  dragOverPosition,
  onDragStart,
  onDragOver,
  onDragLeave,
  onDrop,
  onDragEnd,
  onRemoveImage,
}: ChapterImageGridProps) {
  const effectiveLimit = visibleLimit > 0 ? visibleLimit : Math.min(INITIAL_IMAGE_RENDER_COUNT, images.length);
  const visibleImages = images.slice(0, effectiveLimit);

  return (
    <div
      className={cn(
        "grid gap-3",
        expanded ? "grid-cols-2 min-[520px]:grid-cols-3 md:grid-cols-4 lg:grid-cols-5" : "grid-cols-2 min-[420px]:grid-cols-3 md:grid-cols-4"
      )}
    >
      {visibleImages.map((img, idx) => (
        <div
          key={img.id}
          draggable={!isSubmitting}
          onDragStart={(e) => onDragStart(e, img.id)}
          onDragOver={(e) => onDragOver(e, img.id)}
          onDragLeave={(e) => onDragLeave(e, img.id)}
          onDrop={(e) => onDrop(e, img.id)}
          onDragEnd={onDragEnd}
          style={{
            contentVisibility: 'auto',
            containIntrinsicSize: expanded ? '160px 240px' : '120px 180px',
          }}
          className={cn(
            "relative aspect-[2/3] cursor-move contain-layout contain-paint",
            !expanded && "group"
          )}
        >
          <div
            className={cn(
              "w-full h-full overflow-hidden rounded-[10px] border bg-slate-100 shadow-sm dark:bg-slate-800 relative",
              !expanded && "transition-shadow group-hover:shadow-md",
              draggedImageId === img.id ? "opacity-60 scale-[0.98] border-primary" : "border-border/40",
              img.isNew && "ring-2 ring-primary/50"
            )}
          >
            <span className="absolute top-1.5 left-1.5 bg-black/75 text-white text-[11px] font-bold px-1.5 py-0.5 rounded-md z-10 border border-white/20 select-none shadow">
              #{idx + 1}
            </span>
            {img.isNew && (
              <span className="absolute bottom-1.5 left-1.5 bg-blue-500/90 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-md z-10 select-none">
                MỚI
              </span>
            )}
            <Image
              src={img.isNew ? img.url : getOptimizedImageUrl(img.url)}
              alt={`Ảnh ${idx + 1}`}
              fill
              sizes={expanded ? "(max-width: 420px) 45vw, (max-width: 768px) 28vw, 220px" : "(max-width: 420px) 45vw, (max-width: 768px) 28vw, 160px"}
              loading="lazy"
              decoding="async"
              unoptimized
              draggable={false}
              className={cn(
                "object-cover",
                !expanded && "transition-transform duration-150 group-hover:scale-[1.02]"
              )}
            />
            <button
              type="button"
              onClick={() => onRemoveImage(img.id)}
              title="Xóa ảnh"
              aria-label="Xóa ảnh"
              className="absolute top-1.5 right-1.5 z-10 flex items-center justify-center rounded-full border border-white/40 bg-rose-600 p-1.5 text-white shadow-md transition-colors hover:bg-rose-700 active:scale-95"
            >
              <X className="h-3.5 w-3.5 stroke-[2.5]" />
            </button>
          </div>
          {dragOverImageId === img.id && dragOverPosition && (
            <div
              className={cn(
                "absolute top-0 bottom-0 w-[4px] bg-primary z-30 pointer-events-none transition-all duration-75",
                dragOverPosition === 'before' ? "-left-[9px] rounded-full" : "-right-[9px] rounded-full"
              )}
              style={{ boxShadow: '0 0 10px hsl(var(--primary))' }}
            />
          )}
        </div>
      ))}
    </div>
  );
});

const revokeImagePreview = (image: ChapterImage) => {
  if (image.isNew && image.url.startsWith('blob:') && typeof URL !== 'undefined') {
    URL.revokeObjectURL(image.url);
  }
};

const mapChapterToEditState = (ch: Chapter, idx: number, idPrefix: string): ChapterEditState => ({
  _id: ch._id,
  title: ch.title || `Chương ${ch.chapterNumber || idx + 1}`,
  chapterNumber: ch.chapterNumber || idx + 1,
  content: ch.content || '',
  translator: ch.translator || '',
  accessType: ch.accessType || 'inherit',
  sharedWith: Array.isArray(ch.sharedWith) ? ch.sharedWith : [],
  images: (Array.isArray(ch.images) ? ch.images : []).map((url, imgIdx) => ({
    id: `${idPrefix}-${ch.chapterNumber || idx + 1}-${imgIdx}`,
    isNew: false,
    url,
  })),
});

export function EditPostForm({ post, open, onOpenChange, onPostUpdated, availableTags = [] }: EditPostFormProps) {
  const { showProgress, updateProgress } = useUploadProgress();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isLoadingDetails, setIsLoadingDetails] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const [title, setTitle] = useState(post.title);
  const [tags, setTags] = useState<string[]>(post.tags || []);
  const [author, setAuthor] = useState(post.author);
  const [translator, setTranslator] = useState(post.translator || '');

  const [chapters, setChapters] = useState<ChapterEditState[]>([]);
  const [selectedChapterIndex, setSelectedChapterIndex] = useState<number>(0);
  const [draggedImageId, setDraggedImageId] = useState<string | null>(null);
  const [dragOverImageId, setDragOverImageId] = useState<string | null>(null);
  const [dragOverPosition, setDragOverPosition] = useState<'before' | 'after' | null>(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [visibleImageLimit, setVisibleImageLimit] = useState(0);
  const [uploadMode, setUploadMode] = useState<'images' | 'zip'>('images');
  const [isExtractingZip, setIsExtractingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState<ZipExtractProgress | null>(null);
  const [isDraggingZip, setIsDraggingZip] = useState(false);
  const zipDragCounterRef = useRef(0);
  const [reuploadingState, setReuploadingState] = useState<{ current: number, total: number } | null>(null);
  const [expectedUpdatedAt, setExpectedUpdatedAt] = useState<string | undefined>(() => toIsoString(post.updatedAt));
  const [isClearImagesConfirmOpen, setIsClearImagesConfirmOpen] = useState(false);
  const chaptersRef = useRef<ChapterEditState[]>([]);

  const hasFullChapters =
    Array.isArray(post.chapters) &&
    post.chapters.length > 0 &&
    post.chapters.some(
      (ch) =>
        (Array.isArray(ch.images) && ch.images.length > 0) ||
        (typeof ch.content === 'string' && ch.content.length > 0)
    );

  const [prevOpenPost, setPrevOpenPost] = useState<{ open: boolean; post: Post }>({
    open: false,
    post,
  });

  if (prevOpenPost.open !== open || (open && prevOpenPost.post !== post)) {
    setPrevOpenPost({ open, post });
    setIsExpanded(false);
    setVisibleImageLimit(0);
    if (open) {
      setTitle(post.title);
      setTags(post.tags || []);
      setAuthor(post.author);
      setTranslator(post.translator || '');
      setExpectedUpdatedAt(toIsoString(post.updatedAt));
      if (Array.isArray(post.chapters) && post.chapters.length > 0) {
        setChapters(
          post.chapters.map((ch, idx) => mapChapterToEditState(ch, idx, `init-${post._id}`))
        );
        setSelectedChapterIndex(0);
      } else {
        setChapters([]);
        setSelectedChapterIndex(0);
      }
      setIsLoadingDetails(!hasFullChapters);
    } else {
      setIsLoadingDetails(false);
      setExpectedUpdatedAt(undefined);
      setIsClearImagesConfirmOpen(false);
      setChapters([]);
    }
  }

  useEffect(() => {
    if (!open || hasFullChapters) return;

    const controller = new AbortController();
    fetch(`/api/posts/${post._id}`, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData?.error || `Không thể tải chi tiết truyện (${res.status})`);
        }
        return res.json() as Promise<PostDetailsResponse>;
      })
      .then((data: PostDetailsResponse) => {
        if (typeof data.updatedAt === 'string' && data.updatedAt.trim()) {
          setExpectedUpdatedAt(data.updatedAt);
        }
        const fetchedChapters: Chapter[] =
          Array.isArray(data.chapters) && data.chapters.length > 0
            ? data.chapters
            : [
                {
                  title: 'Chương 1',
                  chapterNumber: 1,
                  content: data.content || post.content || '',
                  images: data.images || post.images || [],
                  translator: data.translator || post.translator || '',
                  accessType: 'inherit',
                },
              ];

        setChapters(
          fetchedChapters.map((ch, idx) => mapChapterToEditState(ch, idx, `fetched-${post._id}`))
        );
        setSelectedChapterIndex(0);
      })
      .catch((err: unknown) => {
        if ((err as { name?: string } | null)?.name === 'AbortError') return;
        console.error('Lỗi tải chi tiết truyện:', err);
        const msg = err instanceof Error ? err.message : 'Lỗi không xác định';
        notify.error('Không tải được chi tiết truyện', msg);
        if (!post.chapters || post.chapters.length === 0) {
          setChapters([
            mapChapterToEditState(
              {
                title: 'Chương 1',
                chapterNumber: 1,
                content: post.content || '',
                translator: post.translator || '',
                accessType: 'inherit',
                images: post.images || [],
              },
              0,
              `fallback-${post._id}`
            ),
          ]);
          setSelectedChapterIndex(0);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoadingDetails(false);
        }
      });

    return () => controller.abort();
  }, [open, hasFullChapters, post]);

  useEffect(() => {
    if (!open) {
      chaptersRef.current.forEach((chapter) => chapter.images.forEach(revokeImagePreview));
    }
    chaptersRef.current = chapters;
  }, [open, chapters]);

  useEffect(() => () => {
    chaptersRef.current.forEach((chapter) => chapter.images.forEach(revokeImagePreview));
  }, []);

  const activeChapter = chapters[selectedChapterIndex] || EMPTY_CHAPTER;

  const updateActiveChapter = useCallback((updater: (prev: ChapterEditState) => ChapterEditState) => {
    setChapters((prev) =>
      prev.map((ch, idx) => (idx === selectedChapterIndex ? updater(ch) : ch))
    );
  }, [selectedChapterIndex]);

  const totalActiveImages = activeChapter.images.length;
  const [prevBatchSync, setPrevBatchSync] = useState({ open, isExpanded, selectedChapterIndex, totalActiveImages });
  if (
    prevBatchSync.open !== open ||
    prevBatchSync.isExpanded !== isExpanded ||
    prevBatchSync.selectedChapterIndex !== selectedChapterIndex ||
    prevBatchSync.totalActiveImages !== totalActiveImages
  ) {
    setPrevBatchSync({ open, isExpanded, selectedChapterIndex, totalActiveImages });
    setVisibleImageLimit(
      open ? Math.min(INITIAL_IMAGE_RENDER_COUNT, totalActiveImages) : 0
    );
  }

  useEffect(() => {
    if (!open) return;

    const totalImages = activeChapter.images.length;
    const initialLimit = Math.min(INITIAL_IMAGE_RENDER_COUNT, totalImages);
    if (totalImages <= initialLimit) return;

    let nextLimit = initialLimit;
    let timeoutId: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;

    const queueNextBatch = () => {
      timeoutId = setTimeout(() => {
        if (cancelled) return;
        nextLimit = Math.min(nextLimit + IMAGE_RENDER_BATCH_SIZE, totalImages);
        setVisibleImageLimit(nextLimit);
        if (nextLimit < totalImages) queueNextBatch();
      }, IMAGE_RENDER_BATCH_DELAY_MS);
    };

    queueNextBatch();

    return () => {
      cancelled = true;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [open, activeChapter.images.length, isExpanded, selectedChapterIndex]);

  const processZipFile = async (file: File) => {
    setIsExtractingZip(true);
    setZipProgress({ current: 0, total: 100, percent: 0 });
    try {
      const extractedFiles = await extractImagesFromZip(file, (p) => {
        setZipProgress(p);
      });

      const newImages = extractedFiles.map<ChapterImage>((f) => ({
        id: generateId(),
        isNew: true,
        url: URL.createObjectURL(f),
        file: f,
      }));

      updateActiveChapter((ch) => ({
        ...ch,
        images: [...ch.images, ...newImages],
      }));

      notify.success(`Đã giải nén thành công ${extractedFiles.length} ảnh từ file zip!`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Lỗi khi giải nén file zip';
      notify.error('Giải nén zip thất bại', message);
    } finally {
      setIsExtractingZip(false);
      setZipProgress(null);
    }
  };

  const handleImageSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files || []);
    if (!selectedFiles.length) return;

    e.target.value = '';

    const zipFiles = selectedFiles.filter(isZipFile);
    if (zipFiles.length > 0) {
      notify.error('Mục này chỉ hỗ trợ tải ảnh. Vui lòng chuyển sang tab "File .ZIP" để tải file zip.');
    }

    const regularImages = selectedFiles.filter(
      (f) => !isZipFile(f) && (f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(f.name))
    );

    if (regularImages.length === 0) return;

    const newImages = regularImages.map<ChapterImage>((file) => ({
      id: generateId(),
      isNew: true,
      url: URL.createObjectURL(file),
      file,
    }));

    updateActiveChapter((ch) => ({
      ...ch,
      images: [...ch.images, ...newImages],
    }));
  };

  const handleZipInputChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    await processZipFile(file);
  };

  const handleZipDragEnter = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isSubmitting || isExtractingZip) return;
    zipDragCounterRef.current += 1;
    if (e.dataTransfer.items && e.dataTransfer.items.length > 0) {
      setIsDraggingZip(true);
    }
  };

  const handleZipDragLeave = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    zipDragCounterRef.current -= 1;
    if (zipDragCounterRef.current <= 0) {
      zipDragCounterRef.current = 0;
      setIsDraggingZip(false);
    }
  };

  const handleZipDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (isSubmitting || isExtractingZip) return;
    e.dataTransfer.dropEffect = 'copy';
    if (!isDraggingZip) setIsDraggingZip(true);
  };

  const handleZipDrop = async (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    zipDragCounterRef.current = 0;
    setIsDraggingZip(false);
    if (isSubmitting || isExtractingZip) return;

    const files = Array.from(e.dataTransfer.files || []);
    if (!files.length) return;

    const zipFiles = files.filter(isZipFile);
    const regularImages = files.filter(
      (f) => !isZipFile(f) && (f.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(f.name))
    );

    if (zipFiles.length > 0) {
      for (const zip of zipFiles) {
        await processZipFile(zip);
      }
    }

    if (regularImages.length > 0) {
      const newImages = regularImages.map<ChapterImage>((file) => ({
        id: generateId(),
        isNew: true,
        url: URL.createObjectURL(file),
        file,
      }));

      updateActiveChapter((ch) => ({
        ...ch,
        images: [...ch.images, ...newImages],
      }));
    }
  };

  const removeImage = useCallback((idToRemove: string) => {
    updateActiveChapter((ch) => {
      const removedImage = ch.images.find((img) => img.id === idToRemove);
      if (removedImage) revokeImagePreview(removedImage);
      return {
        ...ch,
        images: ch.images.filter((img) => img.id !== idToRemove),
      };
    });
  }, [updateActiveChapter]);

  const clearActiveChapterImages = () => {
    updateActiveChapter((ch) => {
      ch.images.forEach(revokeImagePreview);
      return { ...ch, images: [] };
    });
    setIsExpanded(false);
  };

  const handleDragStart = useCallback((e: DragEvent<HTMLDivElement>, id: string) => {
    e.dataTransfer.effectAllowed = 'move';
    setDraggedImageId(id);
  }, []);

  const handleDragOver = useCallback((e: DragEvent<HTMLDivElement>, targetId: string) => {
    e.preventDefault();
    if (!draggedImageId || draggedImageId === targetId) {
      setDragOverImageId(null);
      setDragOverPosition(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const isBefore = mouseX < rect.width / 2;
    const position = isBefore ? 'before' : 'after';

    setDragOverImageId(targetId);
    setDragOverPosition(position);
    e.dataTransfer.dropEffect = 'move';
  }, [draggedImageId]);

  const handleDragLeave = useCallback((_e: DragEvent<HTMLDivElement>, targetId: string) => {
    setDragOverImageId((current) => {
      if (current === targetId) {
        setDragOverPosition(null);
        return null;
      }
      return current;
    });
  }, []);

  const handleDrop = useCallback((e: DragEvent<HTMLDivElement>, targetId: string) => {
    e.preventDefault();
    if (!draggedImageId) return;

    if (draggedImageId !== targetId) {
      updateActiveChapter((ch) => {
        const newImages = [...ch.images];
        const draggedIdx = newImages.findIndex((img) => img.id === draggedImageId);
        if (draggedIdx === -1) return ch;

        const [draggedItem] = newImages.splice(draggedIdx, 1);

        let targetIdx = newImages.findIndex((img) => img.id === targetId);
        if (targetIdx === -1) return ch;

        if (dragOverPosition === 'after') {
          targetIdx += 1;
        }

        newImages.splice(targetIdx, 0, draggedItem);
        return { ...ch, images: newImages };
      });
    }

    setDraggedImageId(null);
    setDragOverImageId(null);
    setDragOverPosition(null);
  }, [draggedImageId, dragOverPosition, updateActiveChapter]);

  const handleDragEnd = useCallback(() => {
    setDraggedImageId(null);
    setDragOverImageId(null);
    setDragOverPosition(null);
  }, []);

  const handleAddChapter = () => {
    const nextNum = chapters.length + 1;
    const newChap: ChapterEditState = {
      title: `Chương ${nextNum}`,
      chapterNumber: nextNum,
      content: '',
      images: [],
      translator: translator || '',
      accessType: 'inherit',
    };
    setChapters((prev) => [...prev, newChap]);
    setSelectedChapterIndex(chapters.length);
  };

  const handleDeleteChapter = (indexToDelete: number) => {
    if (chapters.length <= 1) {
      notify.error('Bài viết phải có ít nhất một chương');
      return;
    }
    chapters[indexToDelete]?.images.forEach(revokeImagePreview);
    setChapters((prev) => prev.filter((_, i) => i !== indexToDelete));
    if (selectedChapterIndex >= indexToDelete && selectedChapterIndex > 0) {
      setSelectedChapterIndex(selectedChapterIndex - 1);
    }
  };

  const handleSyncDrive = async () => {
    try {
      setIsSyncing(true);
      const chapterName = activeChapter.title || `Chương ${activeChapter.chapterNumber}`;
      const syncedUrls = await syncDriveImages(title, post._id, chapterName);

      const newSyncedImages: ChapterImage[] = syncedUrls.map(url => ({
        id: generateId(),
        isNew: false,
        url,
      }));

      updateActiveChapter((ch) => {
        ch.images.forEach(revokeImagePreview);
        return {
          ...ch,
          images: newSyncedImages,
        };
      });
      notify.success(`Đã đồng bộ ${syncedUrls.length} ảnh từ Google Drive cho chương hiện tại.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown error';
      notify.error('Đồng bộ thất bại', msg);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleReuploadChapterImages = async () => {
    const imagesToProcess = activeChapter.images.filter(img => !img.isNew);
    if (imagesToProcess.length === 0) {
      notify.info('Không có ảnh cũ nào cần chuẩn hoá trong chương này.');
      return;
    }

    setReuploadingState({ current: 0, total: imagesToProcess.length });
    
    try {
      const processedImages: ChapterImage[] = [];
      const sanitizedTitle = sanitizeFileName(title || 'truyen');
      const chapNum = activeChapter.chapterNumber;

      for (let i = 0; i < activeChapter.images.length; i++) {
        const img = activeChapter.images[i];
        if (img.isNew) {
          processedImages.push(img);
          continue;
        }

        const formattedIndex = String(i + 1).padStart(3, '0');
        const fileName = `${sanitizedTitle}_chap_${chapNum}_${formattedIndex}.webp`;

        const imageId = extractDriveImageId(img.url);
        if (!imageId) {
          throw new Error(`Không tìm thấy ID ảnh hợp lệ cho ảnh ${i + 1}`);
        }
        const url = `/api/image/${encodeURIComponent(imageId)}?raw=1`;
        const response = await fetch(url);
        if (!response.ok) throw new Error(`Lỗi khi tải ảnh ${i + 1}`);
        const blob = await response.blob();
        const file: FileWithSkipCompression = new File([blob], fileName, { type: blob.type || 'image/webp' });
        file.skipCompression = true;

        processedImages.push({
          id: generateId(),
          isNew: true,
          url: URL.createObjectURL(file),
          file
        });

        setReuploadingState(prev => prev ? { ...prev, current: prev.current + 1 } : null);
      }

      updateActiveChapter((ch) => {
        ch.images.forEach(revokeImagePreview);
        return {
          ...ch,
          images: processedImages,
        };
      });

      notify.success(`Đã chuẩn hoá tên ${imagesToProcess.length} ảnh. Vui lòng bấm "Lưu thay đổi" để upload.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi không xác định';
      notify.error('Lỗi khi chuẩn hoá ảnh', msg);
    } finally {
      setReuploadingState(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify.error('Vui lòng điền tiêu đề truyện');
      return;
    }

    for (let i = 0; i < chapters.length; i++) {
      const ch = chapters[i];
      if (!ch.content.trim() && ch.images.length === 0) {
        notify.error(`Chương "${ch.title}" cần có ít nhất nội dung chữ hoặc một hình ảnh`);
        setSelectedChapterIndex(i);
        return;
      }
    }

    const currentTitle = title.trim();
    const currentAuthor = author.trim();
    const currentTranslator = translator.trim();
    const currentTags = tags;

    const totalNewFiles = chapters.reduce((sum, ch) => sum + ch.images.filter(img => img.isNew).length, 0);

    setIsSubmitting(true);

    let taskId = '';
    if (totalNewFiles > 0) {
      taskId = showProgress(`Đang cập nhật "${currentTitle}"`, totalNewFiles);
    }

    try {
      let uploadedCount = 0;
      const updatedChaptersPayload = [];

      for (let i = 0; i < chapters.length; i++) {
        const ch = chapters[i];

        const sanitizedTitle = sanitizeFileName(currentTitle || 'truyen');
        const newFiles: File[] = [];
        
        ch.images.forEach((img, idx) => {
          if (img.isNew && img.file) {
            const ext = img.file.name.split('.').pop() || 'webp';
            const formattedIndex = String(idx + 1).padStart(3, '0');
            const fileName = `${sanitizedTitle}_chap_${ch.chapterNumber}_${formattedIndex}.${ext}`;
            const newFile: FileWithSkipCompression = new File([img.file], fileName, { type: img.file.type });
            if ((img.file as FileWithSkipCompression).skipCompression) {
              newFile.skipCompression = true;
            }
            newFiles.push(newFile);
          }
        });

        let uploadedUrls: string[] = [];

        if (newFiles.length > 0) {
          const chapterName = ch.title || `Chương ${ch.chapterNumber}`;
          uploadedUrls = await uploadImages(
            newFiles,
            currentTitle,
            post._id,
            (completed) => {
              if (taskId) updateProgress(taskId, uploadedCount + completed, totalNewFiles, 'uploading');
            },
            chapterName
          );
          uploadedCount += newFiles.length;
        }

        let newUrlIndex = 0;
        const finalImageUrls = ch.images.map(img => {
          if (img.isNew) {
            return uploadedUrls[newUrlIndex++];
          }
          return img.url;
        });

        updatedChaptersPayload.push({
          ...(ch._id ? { _id: ch._id } : {}),
          title: ch.title.trim() || `Chương ${i + 1}`,
          chapterNumber: i + 1,
          content: ch.content.trim(),
          images: finalImageUrls,
          translator: ch.translator?.trim() || '',
          accessType: ch.accessType || 'inherit',
          ...(Array.isArray(ch.sharedWith) ? { sharedWith: ch.sharedWith } : {}),
        });
      }

      if (totalNewFiles > 0 && taskId) {
        updateProgress(taskId, totalNewFiles, totalNewFiles, 'saving');
      }

      const response = await fetch(`/api/posts/${post._id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: currentTitle,
          tags: currentTags,
          author: currentAuthor,
          translator: currentTranslator,
          chapters: updatedChaptersPayload,
          content: updatedChaptersPayload[0]?.content || '',
          images: updatedChaptersPayload[0]?.images || [],
          hasUploadTask: totalNewFiles > 0 && Boolean(taskId),
          ...(expectedUpdatedAt ? { expectedUpdatedAt } : {}),
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data?.details || data?.error || `Server error ${response.status}`);
      }

      const updatedPost = await response.json().catch(() => null);

      if (totalNewFiles > 0 && taskId) {
        updateProgress(taskId, totalNewFiles, totalNewFiles, 'success');
      } else {
        notify.success('Cập nhật bài viết thành công');
      }

      onOpenChange(false);
      onPostUpdated(updatedPost);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      notify.error(`Lỗi: ${message}`);
      console.error('Lỗi khi cập nhật bài viết:', error);

      if (totalNewFiles > 0 && taskId) {
        updateProgress(taskId, 0, totalNewFiles, 'error', message);
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderFormActions = (className?: string) => (
    <div className={cn("flex flex-wrap justify-end gap-2 border-t border-border/40 pt-4 pb-1", className)}>
      <Button
        type="button"
        variant="outline"
        onClick={() => onOpenChange(false)}
        disabled={isSubmitting || isLoadingDetails || isExtractingZip}
        className="min-w-20 rounded-[8px]"
        size="sm"
      >
        Hủy
      </Button>
      <Button type="submit" disabled={isSubmitting || isLoadingDetails || isExtractingZip} className="min-w-[118px] rounded-[8px]" size="sm">
        {isSubmitting && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
        {isExtractingZip ? 'Đang giải nén...' : isLoadingDetails ? 'Đang tải dữ liệu...' : isSubmitting ? 'Đang lưu...' : 'Lưu thay đổi'}
      </Button>
    </div>
  );

  const renderImageGrid = (expanded = false) => (
    <ChapterImageGrid
      images={activeChapter.images}
      visibleLimit={visibleImageLimit}
      expanded={expanded}
      isSubmitting={isSubmitting}
      draggedImageId={draggedImageId}
      dragOverImageId={dragOverImageId}
      dragOverPosition={dragOverPosition}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onDragEnd={handleDragEnd}
      onRemoveImage={removeImage}
    />
  );

  const openImagePopup = () => {
    setVisibleImageLimit(Math.min(INITIAL_IMAGE_RENDER_COUNT, activeChapter.images.length));
    setIsExpanded(true);
  };

  const closeImagePopup = () => {
    setIsExpanded(false);
    setVisibleImageLimit(Math.min(INITIAL_IMAGE_RENDER_COUNT, activeChapter.images.length));
  };

  const handleDialogOpenChange = (nextOpen: boolean, eventDetails?: { reason?: string }) => {
    if (!nextOpen && (eventDetails?.reason === 'outsidePress' || eventDetails?.reason === 'outside-press')) {
      return;
    }
    if (!nextOpen && (isExtractingZip || isSubmitting)) {
      return;
    }
    onOpenChange(nextOpen);
  };

  return (
    <>
    <Dialog open={open} onOpenChange={handleDialogOpenChange} disablePointerDismissal>
      <DialogContent className={cn(
        "overflow-y-auto overscroll-contain custom-scrollbar rounded-[12px] border border-border shadow-2xl dark:shadow-primary/20 bg-popover text-popover-foreground p-5 duration-75 flex flex-col sm:p-6 data-open:fade-in-0 data-closed:fade-out-0",
        "!max-w-[min(720px,calc(100vw-2rem))] w-[min(720px,calc(100vw-2rem))] max-h-[92vh] space-y-5"
      )}>
        <DialogHeader>
          <DialogTitle className="text-xl font-medium">Chỉnh sửa bài viết</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0 space-y-5">
          <div className="space-y-5">
            <label className="block text-sm font-medium text-slate-900 dark:text-white mb-2">
              Tiêu đề bộ truyện
            </label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Tiêu đề"
              maxLength={100}
              disabled={isSubmitting}
              className="rounded-[8px]"
            />
            <p className="text-xs text-muted-foreground mt-1">{title.length}/100</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-900 dark:text-white mb-2">
              Tag (không bắt buộc)
            </label>
            <TagPicker
              selectedTags={tags}
              onChange={setTags}
              availableTags={availableTags}
              disabled={isSubmitting}
              placeholder="Nhập tag rồi nhấn Enter"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-slate-900 dark:text-white mb-2">
              Tác giả (tuỳ chọn)
            </label>
            <Input
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder="Tên tác giả"
              disabled={isSubmitting}
              className="rounded-[8px]"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-slate-900 dark:text-white mb-2">
              Dịch giả (tuỳ chọn)
            </label>
            <Input
              value={translator}
              onChange={(e) => setTranslator(e.target.value)}
              placeholder="Tên dịch giả"
              disabled={isSubmitting}
              className="rounded-[8px]"
            />
          </div>

          <div className="border-border/50 flex flex-col min-h-0 pt-4 border-t space-y-4">
            <div className="flex flex-col gap-2 min-[420px]:flex-row min-[420px]:items-center min-[420px]:justify-between">
              <label className="block text-sm font-semibold text-slate-900 dark:text-white">
                Danh sách Chương ({chapters.length})
              </label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleAddChapter}
                disabled={isSubmitting}
                className="h-8 self-start rounded-lg px-2.5 text-xs min-[420px]:self-auto"
              >
                <Plus className="w-3.5 h-3.5" /> Thêm chương
              </Button>
            </div>

            <div className="flex items-center gap-2 mb-4">
              <Select
                value={selectedChapterIndex.toString()}
                onValueChange={(val) => setSelectedChapterIndex(parseInt(val || '0', 10))}
                disabled={isSubmitting || isLoadingDetails}
              >
                <SelectTrigger className="flex-1 min-w-0 bg-background overflow-hidden text-left">
                  <SelectValue placeholder="Chọn chương...">
                    <span className="truncate block w-full">{activeChapter.title || `Chương ${selectedChapterIndex + 1}`}</span>
                  </SelectValue>
                </SelectTrigger>
                <SelectContent alignItemWithTrigger={false} className="max-w-[calc(100vw-2rem)] sm:max-w-md">
                  {chapters.map((ch, idx) => (
                    <SelectItem key={`chapter-option-${idx}`} value={idx.toString()}>
                      <span className="truncate block max-w-[200px] sm:max-w-[300px]">{ch.title || `Chương ${idx + 1}`}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {chapters.length > 1 && (
                <Button
                  type="button"
                  variant="destructive"
                  size="icon"
                  className="shrink-0 bg-rose-500/10 text-rose-500 hover:bg-rose-500 hover:text-white"
                  title="Xóa chương đang chọn"
                  disabled={isSubmitting || isLoadingDetails}
                  onClick={() => handleDeleteChapter(selectedChapterIndex)}
                >
                  <Trash2 className="w-4 h-4" />
                </Button>
              )}
            </div>

            <div className="rounded-xl border border-border/60 bg-muted/10 flex flex-col min-h-0 p-3 space-y-4 sm:p-4">
              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Tiêu đề Chương ({selectedChapterIndex + 1})
                </label>
                <Input
                  value={activeChapter.title}
                  onChange={(e) =>
                    updateActiveChapter((ch) => ({ ...ch, title: e.target.value }))
                  }
                  placeholder={`Ví dụ: Chương ${selectedChapterIndex + 1}`}
                  maxLength={100}
                  disabled={isSubmitting || isLoadingDetails}
                  className="rounded-[8px]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Dịch giả chương (tuỳ chọn)
                  </label>
                  <Input
                    value={activeChapter.translator || ''}
                    onChange={(e) =>
                      updateActiveChapter((ch) => ({ ...ch, translator: e.target.value }))
                    }
                    placeholder={translator ? `Mặc định: ${translator}` : "Tên dịch giả chương này"}
                    maxLength={100}
                    disabled={isSubmitting || isLoadingDetails}
                    className="rounded-[8px]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                    Quyền truy cập chương
                  </label>
                  <Select
                    value={activeChapter.accessType || 'inherit'}
                    onValueChange={(val) =>
                      updateActiveChapter((ch) => ({ ...ch, accessType: val as ChapterEditState['accessType'] }))
                    }
                    disabled={isSubmitting || isLoadingDetails}
                  >
                    <SelectTrigger className="w-full rounded-[8px] h-9 text-xs bg-background flex items-center justify-between cursor-pointer px-3">
                      <SelectValue placeholder="Chọn quyền">
                        {(val: unknown) => {
                          const v = val || activeChapter.accessType || 'inherit';
                          if (v === 'public') return 'Công khai (Mọi người đọc được)';
                          if (v === 'restricted') return 'Giới hạn (Chỉ người được cấp quyền)';
                          return 'Kế thừa từ bộ truyện';
                        }}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent
                      align="start"
                      side="bottom"
                      sideOffset={4}
                      alignItemWithTrigger={false}
                      className="min-w-[280px] sm:min-w-[320px] w-auto rounded-[8px] border border-border bg-popover p-1 shadow-xl z-50"
                    >
                      <SelectItem value="inherit" className="py-2 text-xs cursor-pointer rounded-[6px]">
                        Kế thừa từ bộ truyện
                      </SelectItem>
                      <SelectItem value="public" className="py-2 text-xs cursor-pointer rounded-[6px]">
                        Công khai (Mọi người đọc được)
                      </SelectItem>
                      <SelectItem value="restricted" className="py-2 text-xs cursor-pointer rounded-[6px]">
                        Giới hạn (Chỉ người được cấp quyền)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-muted-foreground mb-1.5">
                  Nội dung Chương (không bắt buộc)
                </label>
                <Textarea
                  value={activeChapter.content}
                  onChange={(e) =>
                    updateActiveChapter((ch) => ({ ...ch, content: e.target.value }))
                  }
                  placeholder="Nội dung chữ của chương này"
                  rows={4}
                  disabled={isSubmitting}
                  className="rounded-[8px]"
                />
              </div>

              {activeChapter.images.length > 0 && (
                <div>
                  <div className="mb-2 flex flex-col gap-2 min-[480px]:flex-row min-[480px]:items-center min-[480px]:justify-between">
                    <label className="block text-xs font-medium leading-tight text-muted-foreground">
                      Ảnh hiện tại của chương ({activeChapter.images.length})
                    </label>
                    <div className="grid w-full grid-cols-2 gap-1.5 min-[480px]:flex min-[480px]:w-auto min-[480px]:flex-wrap min-[480px]:justify-end min-[480px]:gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="h-7 min-w-0 px-2 text-[11px] leading-none text-blue-600 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/30 dark:hover:bg-blue-900/50 dark:text-blue-400"
                        onClick={handleReuploadChapterImages}
                        disabled={isSubmitting || !!reuploadingState}
                      >
                        {reuploadingState ? (
                          <><RefreshCw className="h-3 w-3 mr-1 animate-spin" /> {reuploadingState.current}/{reuploadingState.total}</>
                        ) : (
                          <><RefreshCw className="h-3 w-3 mr-1" /> Chuẩn hoá & Tải lại</>
                        )}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 min-w-0 px-2 text-[11px] leading-none"
                        onClick={openImagePopup}
                        disabled={isSubmitting || !!reuploadingState}
                      >
                        <Maximize2 className="h-3 w-3 mr-1" /> Phóng to
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-7 min-w-0 px-2 text-[11px] leading-none text-rose-500 hover:text-rose-600 hover:bg-rose-50/50 dark:hover:bg-rose-950/50"
                        onClick={() => setIsClearImagesConfirmOpen(true)}
                        disabled={isSubmitting || isSyncing || !!reuploadingState}
                      >
                        <Trash2 className="h-3 w-3 mr-1" />
                        Xóa tất cả
                      </Button>
                    </div>
                  </div>
                  <div className={cn(
                    "custom-scrollbar overflow-y-auto rounded-lg border border-border/60 bg-background/50 p-2.5 sm:p-3",
                    "max-h-[42vh] min-h-[152px]"
                  )}>
                    {!isExpanded && renderImageGrid()}
                  </div>
                </div>
              )}

              <div>
                <div className="mt-4 mb-2 flex flex-col gap-2 min-[480px]:flex-row min-[480px]:items-center min-[480px]:justify-between">
                  <div className="flex items-center gap-2">
                    <label className="block text-xs font-medium text-muted-foreground">
                      Thêm ảnh mới cho chương này
                    </label>
                    <div className="inline-flex items-center rounded-md bg-secondary/80 p-0.5 border border-border/50 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setUploadMode('images')}
                        disabled={isSubmitting || isExtractingZip}
                        className={cn(
                          "px-2 py-0.5 rounded-[4px] transition-all font-medium cursor-pointer",
                          uploadMode === 'images'
                            ? "bg-background text-foreground shadow-xs"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        Ảnh
                      </button>
                      <button
                        type="button"
                        onClick={() => setUploadMode('zip')}
                        disabled={isSubmitting || isExtractingZip}
                        className={cn(
                          "px-2 py-0.5 rounded-[4px] transition-all font-medium cursor-pointer",
                          uploadMode === 'zip'
                            ? "bg-background text-primary shadow-xs font-semibold"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        File .ZIP
                      </button>
                    </div>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 self-start px-2.5 text-xs min-[480px]:self-auto"
                    onClick={handleSyncDrive}
                    disabled={isSyncing || isSubmitting || isExtractingZip || !!reuploadingState}
                  >
                    <RefreshCw className={cn("h-3 w-3 mr-1.5", isSyncing && "animate-spin")} />
                    {isSyncing ? 'Đang đồng bộ...' : 'Đồng bộ từ Drive'}
                  </Button>
                </div>

                {uploadMode === 'images' ? (
                  <div className="border border-dashed border-input rounded-[8px] p-6 text-center hover:bg-secondary/60 dark:hover:bg-secondary/40 transition-colors bg-background">
                    <input
                      type="file"
                      multiple
                      accept="image/*"
                      onChange={handleImageSelect}
                      disabled={isSubmitting || isExtractingZip}
                      className="hidden"
                      id={`edit-image-input-${selectedChapterIndex}`}
                    />
                    <label
                      htmlFor={`edit-image-input-${selectedChapterIndex}`}
                      className="cursor-pointer block select-none"
                    >
                      <Upload className="h-5 w-5 mx-auto mb-1.5 text-muted-foreground" />
                      <p className="text-xs font-medium text-foreground/80">Click để chọn ảnh tải lên</p>
                      <p className="text-[11px] text-muted-foreground mt-0.5">
                        PNG, JPG, WEBP, GIF tối đa 50MB
                      </p>
                    </label>
                  </div>
                ) : (
                  <div
                    onDragEnter={handleZipDragEnter}
                    onDragLeave={handleZipDragLeave}
                    onDragOver={handleZipDragOver}
                    onDrop={handleZipDrop}
                    className={cn(
                      "border-2 border-dashed rounded-[10px] p-6 text-center transition-all duration-200 relative",
                      isDraggingZip
                        ? "border-primary bg-primary/10 dark:bg-primary/20 scale-[1.01] shadow-lg shadow-primary/10 ring-2 ring-primary/20"
                        : "border-primary/40 hover:border-primary/70 hover:bg-primary/5 bg-primary/[0.02]"
                    )}
                  >
                    <input
                      type="file"
                      accept=".zip,application/zip,application/x-zip-compressed,multipart/x-zip"
                      onChange={handleZipInputChange}
                      disabled={isSubmitting || isExtractingZip}
                      className="hidden"
                      id={`edit-zip-input-${selectedChapterIndex}`}
                    />
                    <label
                      htmlFor={`edit-zip-input-${selectedChapterIndex}`}
                      className={cn(
                        "block select-none",
                        isExtractingZip ? "cursor-wait" : "cursor-pointer"
                      )}
                    >
                      {isExtractingZip ? (
                        <div className="flex flex-col items-center py-1">
                          <Loader2 className="h-6 w-6 text-primary animate-spin mb-1.5" />
                          <p className="text-xs font-medium text-foreground">
                            Đang giải nén tệp .ZIP... {zipProgress ? `(${zipProgress.percent}%)` : ''}
                          </p>
                          {zipProgress && (
                            <div className="w-full max-w-xs bg-secondary rounded-full h-1.5 mt-2 overflow-hidden">
                              <div
                                className="bg-primary h-full transition-all duration-150"
                                style={{ width: `${zipProgress.percent}%` }}
                              />
                            </div>
                          )}
                          <p className="text-[11px] text-muted-foreground mt-1.5">
                            {zipProgress?.currentFileName ? (
                              <span className="truncate max-w-xs block font-mono">
                                {zipProgress.currentFileName}
                              </span>
                            ) : (
                              'Vui lòng chờ trong giây lát...'
                            )}
                          </p>
                        </div>
                      ) : isDraggingZip ? (
                        <div className="pointer-events-none py-1 flex flex-col items-center">
                          <FileArchive className="h-7 w-7 text-primary animate-bounce mb-1.5" />
                          <p className="text-xs font-semibold text-primary">
                            Thả tệp .ZIP vào đây để giải nén ngay!
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Các ảnh sẽ được tự động giải nén và sắp xếp theo số trang
                          </p>
                        </div>
                      ) : (
                        <>
                          <FileArchive className="h-5 w-5 mx-auto mb-1.5 text-primary" />
                          <p className="text-xs font-medium text-foreground/80">
                            Nhấn để chọn hoặc kéo thả tệp .ZIP vào đây
                          </p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Tự động giải nén và sắp xếp ảnh theo thứ tự số trang
                          </p>
                        </>
                      )}
                    </label>
                  </div>
                )}
                {renderFormActions("mt-6 mb-4")}
              </div>
            </div>
          </div>

        </form>
      </DialogContent>

      {isExpanded && activeChapter.images.length > 0 && (
        <DialogPortal>
          <div
            data-lenis-prevent=""
            className="fixed inset-0 z-[120] flex items-center justify-center bg-black/68 p-3 animate-in fade-in-0 duration-75 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Ảnh hiện tại của chương"
            onClick={(event) => event.stopPropagation()}
          >
            <div
              data-lenis-prevent=""
              className="flex max-h-[92vh] min-h-0 w-[min(1180px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-[12px] border border-border bg-popover text-popover-foreground shadow-2xl sm:w-[min(1180px,calc(100vw-2rem))]"
              onClick={(event) => event.stopPropagation()}
            >
              <div className="flex flex-col gap-3 border-b border-border/50 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold">
                    Ảnh hiện tại của chương ({activeChapter.images.length})
                  </h3>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Kéo thả ảnh để đổi thứ tự hiển thị.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="self-start rounded-[8px] sm:self-auto"
                  onClick={closeImagePopup}
                >
                  <Minimize2 className="h-3.5 w-3.5 mr-1" />
                  Thu nhỏ
                </Button>
              </div>
              <div
                data-lenis-prevent=""
                className="custom-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain p-4"
                onWheel={(event) => event.stopPropagation()}
                onTouchMove={(event) => event.stopPropagation()}
              >
                {renderImageGrid(true)}
              </div>
            </div>
          </div>
        </DialogPortal>
      )}
    </Dialog>
    <DeleteConfirmDialog
      open={isClearImagesConfirmOpen}
      onOpenChange={setIsClearImagesConfirmOpen}
      onConfirm={() => {
        clearActiveChapterImages();
        setIsClearImagesConfirmOpen(false);
      }}
      title="Xóa tất cả ảnh?"
      description="Bạn có chắc chắn muốn xóa tất cả ảnh hiện tại của chương này?"
      confirmLabel="Xóa tất cả"
    />
    </>
  );
}
