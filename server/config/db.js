import mongoose from 'mongoose';
import dns from 'dns';

let memoryServer = null;
let isUsingMemoryDb = false;

export const connectDB = async () => {
  if (mongoose.connection.readyState === 1) {
    return { mode: isUsingMemoryDb ? 'memory' : 'external', uri: process.env.MONGODB_URI };
  }

  if (globalThis._tableflowDbPromise) {
    return globalThis._tableflowDbPromise;
  }

  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/tableflow';
  const allowFallback = process.env.FALLBACK_MEMORY_DB !== 'false' && !process.env.VERCEL;
  const isRemoteSrv = uri.startsWith('mongodb+srv://');
  const connectOpts = {
    serverSelectionTimeoutMS: isRemoteSrv ? 8000 : 3500,
    family: 4,
    maxPoolSize: 5,
  };

  globalThis._tableflowDbPromise = (async () => {
    try {
      await mongoose.connect(uri, connectOpts);
      console.log(`MongoDB connected: ${mongoose.connection.host} (db: ${mongoose.connection.name})`);
      return { mode: 'external', uri };
    } catch (err) {
      // Retry SRV resolution via public DNS if local OS/router resolver blocks Node c-ares querySrv
      if (isRemoteSrv && /querySrv\s+(ECONNREFUSED|ETIMEOUT|ESERVFAIL)/i.test(err.message)) {
        try {
          dns.setServers(['8.8.8.8', '1.1.1.1']);
          await mongoose.connect(uri, connectOpts);
          console.log(`MongoDB connected via fallback DNS: ${mongoose.connection.host} (db: ${mongoose.connection.name})`);
          return { mode: 'external', uri };
        } catch (retryErr) {
          err = retryErr;
        }
      }
      globalThis._tableflowDbPromise = null;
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
  })();

  return globalThis._tableflowDbPromise;
};

export const isMemoryDatabase = () => isUsingMemoryDb;

export const disconnectDB = async () => {
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
};
