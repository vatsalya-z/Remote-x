import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  extractErrorMessage,
  fetchConnectionStatus,
  fetchPreviewDeviceIdentity,
  fetchSystemInfo,
  reprovisionDeviceIdentity,
  revokeDeviceIdentity,
  rotateDeviceKey,
} from '../services/tauriBridge';
import type {
  ConnectionStatusDto,
  DesktopRoute,
  PreviewDeviceIdentityDto,
  SystemInfoDto,
} from '../types/desktop';

interface AppContextValue {
  route: DesktopRoute;
  setRoute: (route: DesktopRoute) => void;
  connectTargetId: string;
  setConnectTargetId: (deviceId: string) => void;
  openConnectWithId: (deviceId: string) => void;
  loading: boolean;
  identityBusy: boolean;
  error: string | null;
  systemInfo: SystemInfoDto | null;
  deviceIdentity: PreviewDeviceIdentityDto | null;
  connectionStatus: ConnectionStatusDto | null;
  reload: () => Promise<void>;
  refreshSystemInfoSilently: () => Promise<void>;
  rotateIdentityKey: () => Promise<void>;
  revokeIdentity: () => Promise<void>;
  reprovisionIdentity: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<DesktopRoute>('welcome');
  const [connectTargetId, setConnectTargetId] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(true);
  const [identityBusy, setIdentityBusy] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [systemInfo, setSystemInfo] = useState<SystemInfoDto | null>(null);
  const [deviceIdentity, setDeviceIdentity] = useState<PreviewDeviceIdentityDto | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatusDto | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [sys, identity, conn] = await Promise.all([
        fetchSystemInfo(),
        fetchPreviewDeviceIdentity(),
        fetchConnectionStatus(),
      ]);
      setSystemInfo(sys);
      setDeviceIdentity(identity);
      setConnectionStatus(conn);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to load desktop runtime state.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshSystemInfoSilently = useCallback(async () => {
    try {
      const sys = await fetchSystemInfo();
      setSystemInfo(sys);
    } catch {
      // Silent background poll; keep existing state on transient read failure.
    }
  }, []);

  const rotateIdentityKey = useCallback(async () => {
    setIdentityBusy(true);
    setError(null);
    try {
      const updated = await rotateDeviceKey();
      setDeviceIdentity(updated);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to rotate device key.'));
    } finally {
      setIdentityBusy(false);
    }
  }, []);

  const revokeIdentity = useCallback(async () => {
    setIdentityBusy(true);
    setError(null);
    try {
      const updated = await revokeDeviceIdentity();
      setDeviceIdentity(updated);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to revoke device identity.'));
    } finally {
      setIdentityBusy(false);
    }
  }, []);

  const reprovisionIdentity = useCallback(async () => {
    setIdentityBusy(true);
    setError(null);
    try {
      const updated = await reprovisionDeviceIdentity();
      setDeviceIdentity(updated);
    } catch (err) {
      setError(extractErrorMessage(err, 'Failed to re-provision device identity.'));
    } finally {
      setIdentityBusy(false);
    }
  }, []);

  const openConnectWithId = useCallback((deviceId: string) => {
    setConnectTargetId(deviceId);
    setRoute('connect');
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  return (
    <AppContext.Provider
      value={{
        route,
        setRoute,
        connectTargetId,
        setConnectTargetId,
        openConnectWithId,
        loading,
        identityBusy,
        error,
        systemInfo,
        deviceIdentity,
        connectionStatus,
        reload,
        refreshSystemInfoSilently,
        rotateIdentityKey,
        revokeIdentity,
        reprovisionIdentity,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useAppState(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useAppState must be used inside AppProvider');
  }
  return ctx;
}
