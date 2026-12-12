import React from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  ChevronRight,
  ChevronDown,
  Folder,
  FolderOpen,
  Image,
  Video,
  Music,
  FileText,
  LayoutDashboard,
  Network,
  Tag,
} from 'lucide-react';
import { FolderNode } from '@/types';
import { useAppStore } from '@/store';
import { useShallow } from 'zustand/react/shallow';
import { getAccentText, getAccentSelected, getAccentBorder } from '@/utils/accentColors';
import { useRecursiveFolderCounts, useTotalPhotoCount } from '@/hooks/useInfinitePhotos';
import { useTags } from '@/hooks/useTags';
import { generateFolderUrl } from '@/utils/folderUrls';

interface FolderTreeProps {
  folders: FolderNode[];
  currentFolderId: string | null;
  currentTag: string | null;
  onFolderSelect: (folderId: string | null) => void;
  onTagSelect: (tag: string | null) => void;
}

interface FolderItemProps {
  folder: FolderNode;
  level: number;
  currentFolderId: string | null;
  onFolderSelect: (folderId: string | null) => void;
  folderCounts: { [folderId: string]: number };
  /** Full tree, needed to build a folder URL without a store subscription. */
  folderTree: FolderNode[];
}

const FolderItemImpl: React.FC<FolderItemProps> = ({
  folder,
  level,
  currentFolderId,
  onFolderSelect,
  folderCounts,
  folderTree,
}) => {
  const [isExpanded, setIsExpanded] = React.useState(false);
  const accentColor = useAppStore((state) => state.accentColor);
  const navigate = useNavigate();
  const isSelected = currentFolderId === folder.id;
  const hasChildren = folder.children.length > 0;
  const photoCount = folderCounts[folder.id] || 0;

  const handleToggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (hasChildren) {
      setIsExpanded(!isExpanded);
    }
  };

  const handleSelect = () => {
    if (folderTree) {
      const folderUrl = generateFolderUrl(folder, folderTree);
      navigate(folderUrl);
    }
    onFolderSelect(folder.id);
  };

  const getFolderIcon = () => {
    if (folder.icon) {
      switch (folder.icon) {
        case 'book':
          return <FileText className="w-4 h-4" />;
        case 'video':
          return <Video className="w-4 h-4" />;
        case 'music':
          return <Music className="w-4 h-4" />;
        default:
          return <Image className="w-4 h-4" />;
      }
    }
    return isExpanded ? <FolderOpen className="w-4 h-4" /> : <Folder className="w-4 h-4" />;
  };

  return (
    <div>
      <div
        onClick={handleSelect}
        className={`
          flex items-center gap-2 px-3 py-2 text-sm cursor-pointer rounded-md transition-colors
          ${
            isSelected
              ? `${getAccentSelected(accentColor)} border ${getAccentBorder(accentColor)}`
              : `hover:bg-gray-100 dark:hover:bg-gray-900 text-gray-700 dark:text-gray-200`
          }
        `}
        style={{ paddingLeft: `${level * 16 + 12}px` }}
      >
        {hasChildren && (
          <button
            type="button"
            onClick={handleToggle}
            aria-label={`${isExpanded ? 'Collapse' : 'Expand'} ${folder.name}`}
            aria-expanded={isExpanded}
            className="cursor-pointer p-1 hover:bg-gray-200 dark:hover:bg-gray-800 rounded text-gray-500 dark:text-gray-400"
          >
            {isExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
          </button>
        )}
        {!hasChildren && <div className="w-5" />}

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            handleSelect();
          }}
          aria-current={isSelected ? 'page' : undefined}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
        >
          <div
            className={`
            ${isSelected ? getAccentText(accentColor) : 'text-gray-500 dark:text-gray-400'}
          `}
          >
            {getFolderIcon()}
          </div>
          <span className="truncate font-medium">{folder.name}</span>
          {photoCount > 0 && (
            <span className="text-xs text-gray-500 dark:text-gray-400 ml-auto bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded-full">
              {photoCount}
            </span>
          )}
        </button>
      </div>

      {isExpanded && hasChildren && (
        <div>
          {folder.children.map((child) => (
            <FolderItem
              key={child.id}
              folder={child}
              level={level + 1}
              currentFolderId={currentFolderId}
              onFolderSelect={onFolderSelect}
              folderCounts={folderCounts}
              folderTree={folderTree}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const FolderItem = React.memo(FolderItemImpl);

export const FolderTree: React.FC<FolderTreeProps> = ({
  folders,
  currentFolderId,
  currentTag,
  onFolderSelect,
  onTagSelect,
}) => {
  const { accentColor, setCurrentFolder, setCurrentTag, defaultLandingPage, isMobile, setSidebarOpen } =
    useAppStore(
      useShallow((state) => ({
        accentColor: state.accentColor,
        setCurrentFolder: state.setCurrentFolder,
        setCurrentTag: state.setCurrentTag,
        defaultLandingPage: state.defaultLandingPage,
        isMobile: state.isMobile,
        setSidebarOpen: state.setSidebarOpen,
      })),
    );
  const navigate = useNavigate();
  const location = useLocation();
  const isDashboard = location.pathname === '/dashboard';
  const isNetworkPage = location.pathname === '/network';
  const isSettingsPage = location.pathname === '/settings';
  const isTagsPage = !isNetworkPage && (location.pathname === '/tags' || Boolean(currentTag));
  const isAllFiles =
    location.pathname === '/all' ||
    (location.pathname === '/' && defaultLandingPage !== 'dashboard') ||
    (currentFolderId === null &&
      !currentTag &&
      !isDashboard &&
      !isTagsPage &&
      !isNetworkPage &&
      !isSettingsPage);

  const { data: folderCounts = {} } = useRecursiveFolderCounts();
  const { data: totalPhotoCount = 0, isLoading: isLoadingTotalCount } = useTotalPhotoCount();
  const { data: allTags = [], isLoading: isLoadingTags } = useTags();

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col">
      {/* Navigation and Folders */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="px-3 py-1 text-xs font-bold uppercase text-gray-500 dark:text-gray-400">
          Navigation
        </div>

        {/* Dashboard */}
        <button
          type="button"
          className={`
            flex w-full items-center gap-2 px-3 py-2 text-left text-sm cursor-pointer rounded-md transition-colors mb-1
            ${
              isDashboard
                ? `${getAccentSelected(accentColor)} border ${getAccentBorder(accentColor)}`
                : 'hover:bg-gray-100 dark:hover:bg-gray-900 text-gray-700 dark:text-gray-200'
            }
          `}
          onClick={() => {
            navigate('/dashboard');
            if (isMobile) setSidebarOpen(false);
          }}
          aria-current={isDashboard ? 'page' : undefined}
        >
          <LayoutDashboard
            className={`w-4 h-4 ${
              isDashboard ? getAccentText(accentColor) : 'text-gray-500 dark:text-gray-400'
            }`}
          />
          <span className="font-medium">Dashboard</span>
        </button>

        {/* Root folder / All Files */}
        <button
          type="button"
          className={`
            flex w-full items-center gap-2 px-3 py-2 text-left text-sm cursor-pointer rounded-md transition-colors mb-1
            ${
              isAllFiles
                ? `${getAccentSelected(accentColor)} border ${getAccentBorder(accentColor)}`
                : 'hover:bg-gray-100 dark:hover:bg-gray-900 text-gray-700 dark:text-gray-200'
            }
          `}
          onClick={() => {
            setCurrentFolder(null);
            setCurrentTag(null);
            navigate('/all');
            onFolderSelect(null);
            onTagSelect(null);
          }}
          aria-current={isAllFiles ? 'page' : undefined}
        >
          <Folder
            className={`w-4 h-4 ${
              isAllFiles ? getAccentText(accentColor) : 'text-gray-500 dark:text-gray-400'
            }`}
          />
          <span className="font-medium">All Files</span>
          {!isLoadingTotalCount && (
            <span className="text-xs text-gray-500 dark:text-gray-400 ml-auto bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded-full">
              {totalPhotoCount}
            </span>
          )}
        </button>

        {/* Dedicated Tags page */}
        <button
          type="button"
          className={`
            flex w-full items-center gap-2 px-3 py-2 text-left text-sm cursor-pointer rounded-md transition-colors mb-1
            ${
              isTagsPage
                ? `${getAccentSelected(accentColor)} border ${getAccentBorder(accentColor)}`
                : 'hover:bg-gray-100 dark:hover:bg-gray-900 text-gray-700 dark:text-gray-200'
            }
          `}
          onClick={() => {
            navigate('/tags');
            if (isMobile) setSidebarOpen(false);
          }}
          aria-current={location.pathname === '/tags' ? 'page' : undefined}
        >
          <Tag
            className={`w-4 h-4 ${
              isTagsPage ? getAccentText(accentColor) : 'text-gray-500 dark:text-gray-400'
            }`}
          />
          <span className="font-medium">Tags</span>
          {!isLoadingTags && (
            <span className="text-xs text-gray-500 dark:text-gray-400 ml-auto bg-gray-100 dark:bg-gray-800 px-2 py-1 rounded-full">
              {allTags.length}
            </span>
          )}
        </button>

        {/* Dedicated Tag Atlas page */}
        <button
          type="button"
          className={`
            flex w-full items-center gap-2 px-3 py-2 text-left text-sm cursor-pointer rounded-md transition-colors mb-4
            ${
              isNetworkPage
                ? `${getAccentSelected(accentColor)} border ${getAccentBorder(accentColor)}`
                : 'hover:bg-gray-100 dark:hover:bg-gray-900 text-gray-700 dark:text-gray-200'
            }
          `}
          onClick={() => {
            navigate('/network');
            if (isMobile) setSidebarOpen(false);
          }}
          aria-current={isNetworkPage ? 'page' : undefined}
        >
          <Network
            className={`w-4 h-4 ${
              isNetworkPage ? getAccentText(accentColor) : 'text-gray-500 dark:text-gray-400'
            }`}
          />
          <span className="font-medium">Tag Atlas</span>
        </button>

        <div className="px-3 py-1 text-xs font-bold uppercase text-gray-500 dark:text-gray-400">Folders</div>
        {/* Folder tree */}
        {folders.map((folder) => (
          <FolderItem
            key={folder.id}
            folder={folder}
            level={0}
            currentFolderId={currentFolderId}
            onFolderSelect={(id) => {
              onFolderSelect(id);
            }}
            folderCounts={folderCounts}
            folderTree={folders}
          />
        ))}
      </div>
    </div>
  );
};
