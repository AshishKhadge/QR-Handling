import mongoose from 'mongoose';

let memoryServer = null;
let isUsingMemoryDb = false;

export const connectDB = async () => {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/tableflow';
  const allowFallback = process.env.FALLBACK_MEMORY_DB !== 'false';
  const isRemoteSrv = uri.startsWith('mongodb+srv://');

  try {
    await mongoose.connect(uri, {
      serverSelectionTimeoutMS: isRemoteSrv ? 12000 : 3500,
    });
    console.log(`MongoDB connected: ${mongoose.connection.host} (db: ${mongoose.connection.name})`);
    return { mode: 'external', uri };
  } catch (err) {
    if (!allowFallback) {
      console.error('MongoDB connection failed and FALLBACK_MEMORY_DB=false:', err.message);
      throw err;
    }
    console.warn(`Local MongoDB unavailable (${err.message}). Starting isolated MongoMemoryServer...`);
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create({
      instance: {
        dbName: 'tableflow',
      },
    });
    const memUri = memoryServer.getUri();
    await mongoose.connect(memUri);
    isUsingMemoryDb = true;
    console.log(`MongoMemoryServer connected at ${memUri}`);
    return { mode: 'memory', uri: memUri };
  }
};

export const isMemoryDatabase = () => isUsingMemoryDb;

export const disconnectDB = async () => {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
};
