import { initializeApp, getApps, getApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCg9DWEPPpBG4-vyXOKl39kvWYK4bsfmF4",
  authDomain: "chat-application-a2903.firebaseapp.com",
  projectId: "chat-application-a2903",
  storageBucket: "chat-application-a2903.firebasestorage.app",
  messagingSenderId: "873161878269",
  appId: "1:873161878269:web:8a20a735829c6af2f32c94",
};

// Initialize Firebase
console.log("Initializing Firebase with project:", firebaseConfig.projectId);
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const db = getFirestore(app);

export { app, db };
