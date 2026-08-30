import { create } from "zustand";
import { db } from "@/lib/firebase";
import {
  doc,
  setDoc,
  getDoc,
  deleteDoc,
  collection,
  addDoc,
  onSnapshot,
  query,
  orderBy,
  serverTimestamp,
  runTransaction,
} from "firebase/firestore";

export const useWebSocket = create((set, get) => ({
  socket: null,
  lastEvent: null,
  chatMessages: [],
  roomUsers: [],

  connect: () => {
    // No-op: client connection is initialized dynamically when joining a room
    console.log("Firestore adapter loaded");
  },

  disconnect: () => {
    const session = get().socket;
    if (session) {
      // Clear the heartbeat interval
      if (session.heartbeatInterval) {
        clearInterval(session.heartbeatInterval);
      }

      // Unsubscribe from Firestore listeners
      session.unsubscribeMessages();
      session.unsubscribeUsers();

      // Remove the beforeunload listener
      window.removeEventListener("beforeunload", session.handleUnload);

      // Remove the user from the active users list in Firestore
      const userDocRef = doc(
        db,
        "rooms",
        session.roomId,
        "users",
        session.username,
      );
      deleteDoc(userDocRef).catch((err) =>
        console.error("Error removing user session on disconnect:", err),
      );
    }
    set({ socket: null, chatMessages: [], roomUsers: [], lastEvent: null });
  },

  joinRoom: async (roomId, username) => {
    // Clean up any existing session first
    get().disconnect();

    try {
      // Safely access sessionStorage to generate or fetch a client session ID
      let localSessionId = "";
      if (typeof window !== "undefined") {
        localSessionId = sessionStorage.getItem("chat_session_id") || "";
        if (!localSessionId) {
          localSessionId =
            Math.random().toString(36).substring(2) + Date.now().toString(36);
          sessionStorage.setItem("chat_session_id", localSessionId);
        }
      }

      const userDocRef = doc(db, "rooms", roomId, "users", username);

      // Perform atomic read-write transaction to avoid race conditions
      await runTransaction(db, async (transaction) => {
        const userDoc = await transaction.get(userDocRef);

        if (userDoc.exists()) {
          const data = userDoc.data();
          const existingSessionId = data?.sessionId;
          const lastActive = data?.lastActive || 0;
          const now = Date.now();
          const isStale = (now - lastActive) > 30000; // 30 seconds stale threshold

          // Block if the session is active and does not match our local session ID
          if (!isStale && existingSessionId !== localSessionId) {
            throw new Error("Username already taken in this room.");
          }
        }

        // Set or update the presence document inside the transaction
        transaction.set(userDocRef, {
          joinedAt: serverTimestamp(),
          sessionId: localSessionId,
          lastActive: Date.now(),
        });
      });

      // Start periodic heartbeat updates
      const heartbeatInterval = setInterval(async () => {
        try {
          await setDoc(userDocRef, {
            lastActive: Date.now(),
            sessionId: localSessionId,
          }, { merge: true });
        } catch (err) {
          console.error("Heartbeat update failed:", err);
        }
      }, 10000); // Update every 10 seconds

      // Subscribe to real-time messages
      const messagesQuery = query(
        collection(db, "rooms", roomId, "messages"),
        orderBy("timestamp", "asc"),
      );
      const unsubscribeMessages = onSnapshot(messagesQuery, (snapshot) => {
        const msgs = snapshot.docs.map((doc) => ({
          id: doc.id,
          username: doc.data().username,
          message: doc.data().message,
          timestamp: doc.data().timestamp,
        }));
        set({ chatMessages: msgs });
      });

      // Subscribe to real-time users
      const usersQuery = collection(db, "rooms", roomId, "users");
      const unsubscribeUsers = onSnapshot(usersQuery, (snapshot) => {
        const users = snapshot.docs.map((doc) => doc.id);
        set({ roomUsers: users });
      });

      // Handle page unload / tab closed cleanup
      const handleUnload = () => {
        clearInterval(heartbeatInterval);
        const docRef = doc(db, "rooms", roomId, "users", username);
        deleteDoc(docRef);
      };
      window.addEventListener("beforeunload", handleUnload);

      set({
        socket: {
          unsubscribeMessages,
          unsubscribeUsers,
          handleUnload,
          heartbeatInterval,
          roomId,
          username,
        },
        lastEvent: {
          type: "join_success",
          payload: { roomId, username },
        },
      });
    } catch (error) {
      console.error("Error joining room in Firestore:", error);
      set({
        lastEvent: {
          type: "join_error",
          payload: { message: error.message || "Failed to join room." },
        },
      });
    }
  },

  sendMessage: async (roomId, username, message) => {
    try {
      await addDoc(collection(db, "rooms", roomId, "messages"), {
        username,
        message,
        timestamp: serverTimestamp(),
      });
    } catch (error) {
      console.error("Error saving message to Firestore:", error);
    }
  },
}));
