let ioInstance = null;
const onlineUsers = new Map(); // userId -> Set<socketId>

export const setSocketIO = (io) => {
  ioInstance = io;
};

export const getSocketIO = () => ioInstance;

export const addOnlineUser = (userId, socketId) => {
  const key = String(userId);
  if (!onlineUsers.has(key)) {
    onlineUsers.set(key, new Set());
  }
  onlineUsers.get(key).add(socketId);
  broadcastPresence();
};

export const removeOnlineUser = (userId, socketId) => {
  const key = String(userId);
  if (onlineUsers.has(key)) {
    onlineUsers.get(key).delete(socketId);
    if (onlineUsers.get(key).size === 0) {
      onlineUsers.delete(key);
    }
  }
  broadcastPresence();
};

export const getOnlineUserIds = () => Array.from(onlineUsers.keys());

export const broadcastPresence = () => {
  if (!ioInstance) return;
  ioInstance.emit('presence:update', { onlineUserIds: getOnlineUserIds() });
};

export const emitToUser = (userId, event, payload) => {
  if (!ioInstance || !userId) return;
  ioInstance.to(`user:${String(userId)}`).emit(event, payload);
};

export const emitToConversation = (conversationId, event, payload) => {
  if (!ioInstance || !conversationId) return;
  ioInstance.to(`conv:${String(conversationId)}`).emit(event, payload);
};

export const emitRecordUpdate = (moduleName, payload) => {
  if (!ioInstance) return;
  ioInstance.emit('record:updated', { module: moduleName, ...payload });
};
