import React from 'react';
import { BookOpen, Download, FileText, Play } from 'lucide-react';
import { libraryService } from '@/services/libraryService';
import { getFileTypeInfo } from '@/utils/fileTypes';
import type { PhotoMetadata } from '@/types';

const EpubViewer = React.lazy(() =>
  import('./EpubViewer').then((module) => ({ default: module.EpubViewer })),
);

interface FileViewerProps {
  photo: PhotoMetadata;
}

export const FileViewer: React.FC<FileViewerProps> = ({ photo }) => {
  const fileTypeInfo = getFileTypeInfo(photo.ext);

  if (fileTypeInfo.category === 'ebook' && photo.ext.toLowerCase() === 'epub') {
    const fileUrl = libraryService.getPhotoFileUrl(photo.id, photo.ext, photo.name);
    return (
      <div className="flex flex-col items-center justify-center">
        <React.Suspense
          fallback={
            <div className="flex h-full items-center justify-center" role="status">
              Loading book…
            </div>
          }
        >
          <EpubViewer fileUrl={fileUrl} />
        </React.Suspense>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center max-w-2xl mx-auto text-center">
      <div className="text-8xl mb-6 opacity-80">{fileTypeInfo.icon}</div>
      <h2 className="text-2xl font-bold text-white mb-4">{photo.name}</h2>
      <p className="text-lg text-gray-300 mb-6">{fileTypeInfo.displayName}</p>

      <div className="bg-black/50 backdrop-blur-sm rounded-lg p-6 mb-6">
        <div className="grid grid-cols-2 gap-4 text-sm">
          <div>
            <span className="text-gray-400">Size:</span>
            <span className="ml-2 text-white">{libraryService.formatFileSize(photo.size)}</span>
          </div>
          <div>
            <span className="text-gray-400">Modified:</span>
            <span className="ml-2 text-white">{libraryService.formatDate(photo.mtime)}</span>
          </div>
        </div>
      </div>

      <div className="flex gap-4">
        {fileTypeInfo.canPreview ? (
          <button
            type="button"
            onClick={() => {
              const fileUrl = libraryService.getPhotoFileUrl(photo.id, photo.ext, photo.name);
              window.open(fileUrl, '_blank');
            }}
            className="px-6 py-3 bg-blue-600 hover:bg-blue-700 text-white rounded-lg flex items-center gap-2 transition-colors"
          >
            {fileTypeInfo.category === 'audio' && <Play className="w-5 h-5" />}
            {fileTypeInfo.category === 'ebook' && <BookOpen className="w-5 h-5" />}
            {fileTypeInfo.category === 'document' && <FileText className="w-5 h-5" />}
            {fileTypeInfo.canPreview ? 'Open' : 'Download'}
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              const fileUrl = libraryService.getPhotoFileUrl(photo.id, photo.ext, photo.name);
              const link = document.createElement('a');
              link.href = fileUrl;
              link.download = photo.name;
              link.click();
            }}
            className="px-6 py-3 bg-green-600 hover:bg-green-700 text-white rounded-lg flex items-center gap-2 transition-colors"
          >
            <Download className="w-5 h-5" />
            Download
          </button>
        )}
      </div>

      {photo.tags && photo.tags.length > 0 && (
        <div className="mt-6">
          <div className="text-sm text-gray-400 mb-2">Tags:</div>
          <div className="flex flex-wrap gap-2 justify-center">
            {photo.tags.map((tag: string, i: number) => (
              <span key={i} className="px-3 py-1 text-sm bg-white/20 text-white rounded-full">
                {tag}
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
