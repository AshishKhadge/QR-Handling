import dotenv from 'dotenv';
import { connectDB, disconnectDB } from '../config/db.js';
import { runFullSeed } from '../services/seedService.js';

dotenv.config();

const execute = async () => {
  try {
    await connectDB();
    const result = await runFullSeed({ force: true });
    console.log('Seed completed successfully:', result);
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('Seed failed:', err);
    process.exit(1);
  }
};

execute();
