/* eslint-disable @typescript-eslint/no-require-imports */
const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');
const path = require('path');

// Load environment variables from .env.local
const envPath = path.join(__dirname, '.env.local');
const envContent = fs.readFileSync(envPath, 'utf8');

const getEnvVar = (name) => {
  const match = envContent.match(new RegExp(`^${name}=(.*)$`, 'm'));
  return match ? match[1].trim() : null;
};

const supabaseUrl = getEnvVar('NEXT_PUBLIC_SUPABASE_URL');
const supabaseAnonKey = getEnvVar('NEXT_PUBLIC_SUPABASE_ANON_KEY');

console.log('Supabase URL:', supabaseUrl);
console.log('Supabase Anon Key length:', supabaseAnonKey ? supabaseAnonKey.length : 0);

if (!supabaseUrl || !supabaseAnonKey) {
  console.error('Missing Supabase environment variables in .env.local');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseAnonKey);

async function checkStorage() {
  try {
    console.log('\nListing all storage buckets...');
    const { data: buckets, error } = await supabase.storage.listBuckets();
    
    if (error) {
      console.error('Error listing buckets:', error.message);
      return;
    }
    
    console.log('Available buckets:', buckets);
    
    const notesBucket = buckets.find(b => b.name === 'notes');
    if (notesBucket) {
      console.log('\n🎉 "notes" bucket exists!');
      console.log('Bucket Details:', notesBucket);
    } else {
      console.log('\n❌ "notes" bucket does NOT exist!');
      console.log('Attempting to create "notes" bucket...');
      
      const { data, error: createError } = await supabase.storage.createBucket('notes', {
        public: true,
        allowedMimeTypes: ['application/pdf', 'image/png', 'image/jpeg', 'image/jpg'],
        fileSizeLimit: 10485760 // 10MB
      });
      
      if (createError) {
        console.error('Error creating bucket:', createError.message);
        console.log('You might need to create the bucket manually in your Supabase Dashboard (https://supabase.com) under "Storage".');
      } else {
        console.log('🎉 Successfully created "notes" bucket!', data);
      }
    }
  } catch (err) {
    console.error('Unexpected error:', err);
  }
}

checkStorage();
