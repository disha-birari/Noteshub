"use client";

import React from 'react';
import { motion } from 'framer-motion';

const BookLoader = () => {
  return (
    <div className="flex flex-col items-center justify-center gap-8" style={{ perspective: '1000px' }}>
      <div className="relative w-32 h-40">
        {/* Book Cover - Back */}
        <div 
          className="absolute inset-0 bg-[#141413] rounded-r-lg shadow-xl" 
          style={{ transformOrigin: 'left' }} 
        />
        
        {/* Pages */}
        {[1, 2, 3, 4].map((i) => (
          <motion.div
            key={i}
            className="absolute inset-y-1 right-1 w-full bg-white border-l border-[#E5E5DF] rounded-r-sm shadow-xs"
            style={{ 
              transformOrigin: 'left',
              zIndex: 5 - i 
            }}
            initial={{ rotateY: 0 }}
            animate={{ rotateY: -180 }}
            transition={{
              duration: 2,
              repeat: Infinity,
              delay: i * 0.2,
              ease: "easeInOut"
            }}
          />
        ))}

        {/* Book Cover - Front */}
        <motion.div 
          className="absolute inset-0 bg-[#141413] rounded-r-lg shadow-2xl flex flex-col items-center justify-center overflow-hidden"
          style={{ transformOrigin: 'left' }}
          initial={{ rotateY: 0 }}
          animate={{ rotateY: -180 }}
          transition={{
            duration: 2,
            repeat: Infinity,
            delay: 0,
            ease: "easeInOut"
          }}
        >
            <div className="w-1.5 h-full bg-white/10 absolute left-0" />
            <div className="w-12 h-1 bg-[#93C5FD]/50 rounded-full mb-3" />
            <div className="w-8 h-1 bg-white/15 rounded-full" />
            
            {/* Logo on Book */}
            <div className="mt-8 w-8 h-8 border-2 border-white/20 rounded-lg flex items-center justify-center">
               <div className="w-4 h-4 bg-[#93C5FD]/70 rounded-sm" />
            </div>
        </motion.div>
      </div>
      
      <div className="text-center space-y-2.5">
        <motion.h3 
          animate={{ opacity: [0.5, 1, 0.5] }}
          transition={{ duration: 2, repeat: Infinity }}
          className="text-lg font-bold text-[#141413] tracking-tight"
        >
          Preparing your syllabus workspace
        </motion.h3>
        <div className="flex items-center justify-center gap-1">
          {[0, 1, 2].map((dot) => (
            <motion.div
              key={dot}
              animate={{ scale: [1, 1.4, 1], opacity: [0.3, 1, 0.3] }}
              transition={{ duration: 1, repeat: Infinity, delay: dot * 0.2 }}
              className="w-1.5 h-1.5 bg-[#1D4ED8] rounded-full"
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export default BookLoader;
