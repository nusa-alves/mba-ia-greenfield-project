import { config } from 'dotenv';
import { configureTestDatabase } from './test-database';

// Reserve the test destination before reading application defaults from .env.
configureTestDatabase(process.env);
config({ override: false });
