import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
} from 'react';
import { User } from '../types/hrms';
import { authAPI, setToken, removeToken, getToken } from '../api/api';
import { unregisterPush } from '../services/pushNotificationService';
import { stopLiveTracking } from '../services/liveTracker';

interface AuthContextType {
  user: User | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (
    email: string,
    password: string,
  ) => Promise<{
    success: boolean;
    error?: string;
    requires2FA?: boolean;
    pendingToken?: string;
  }>;
  register: (data: {
    name: string;
    email: string;
    password: string;
  }) => Promise<{ success: boolean; error?: string }>;
  loginWithToken: (userData: any, token: string) => Promise<void>;
  logout: () => void;
  updateUser: (data: Partial<User>) => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mapUser(data: any): User {
  return {
    id: data._id || data.id,
    name: data.name,
    email: data.email,
    role: data.role,
    avatar: data.avatar,
    phone: data.phone,
    status: data.status,
    department: data.department,
    company: data.company
      ? {
          id: data.company._id || data.company.id,
          name: data.company.name,
          email: data.company.email,
          status: data.company.status || 'trial',
          subscription: data.company.subscription,
        }
      : undefined,
    subscription: data.company?.subscription,
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const restore = async () => {
      const token = await getToken();
      if (token) {
        try {
          const res = await authAPI.getMe();
          setUser(mapUser(res.data));
        } catch (err: any) {
          if (err.status === 401) {
            await removeToken();
            await stopLiveTracking(); // keeps unsent points for after the next login
            setUser(null);
          }
        }
      }
      setIsLoading(false);
    };
    restore();
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    try {
      const res = await authAPI.login(email, password);
      if (res.data.requires2FA) {
        return {
          success: false,
          requires2FA: true,
          pendingToken: res.data.pendingToken,
        };
      }
      const { token, ...userData } = res.data;
      await setToken(token);
      setUser(mapUser(userData));
      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Login failed' };
    }
  }, []);

  const register = useCallback(
    async (data: { name: string; email: string; password: string }) => {
      try {
        const res = await authAPI.register(data);
        const { token, ...userData } = res.data;
        await setToken(token);
        setUser(mapUser(userData));
        return { success: true };
      } catch (err: any) {
        return { success: false, error: err.message || 'Registration failed' };
      }
    },
    [],
  );

  const loginWithToken = useCallback(async (userData: any, token: string) => {
    await setToken(token);
    setUser(mapUser(userData));
  }, []);

  const logout = useCallback(async () => {
    // Drop this device from the signed-in devices list (best effort)
    try {
      await authAPI.removeCurrentSession();
    } catch {}
    await stopLiveTracking(true);
    await unregisterPush();
    await removeToken();
    setUser(null);
  }, []);

  const updateUser = useCallback((data: Partial<User>) => {
    setUser(prev => (prev ? { ...prev, ...data } : null));
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        isAuthenticated: !!user,
        isLoading,
        login,
        register,
        loginWithToken,
        logout,
        updateUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be within AuthProvider');
  return ctx;
}
