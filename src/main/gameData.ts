// Entry of dist/main/gameData.mjs: everything that reads the game's own files.
export { openGameFiles, type GameFiles } from './gameFiles';
export { gemIconPath, itemIconPath, readIconIndex, type IconIndex } from './iconPaths';
export { readPassiveTree, readTreeArt, readTreeMap } from './passiveTree';
export { ICON_PX, openIconCache, type IconCache } from './iconCache';
