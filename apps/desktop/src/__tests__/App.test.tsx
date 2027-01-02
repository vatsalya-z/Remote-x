import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { App } from '../app/App';
import { DeviceIdCard } from '../components/DeviceIdCard';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { HostApprovalModal } from '../components/HostApprovalModal';
import { PermissionOnboardingModal } from '../components/PermissionOnboardingModal';
import {
  avccCodecString,
  mapPointerToVideoRect,
  RemoteVideoCanvas,
} from '../components/RemoteVideoCanvas';
import { AddressBookScreen } from '../features/address-book/AddressBookScreen';
import { DiagnosticsScreen } from '../features/diagnostics/DiagnosticsScreen';
import { HistoryScreen } from '../features/history/HistoryScreen';
import {
  clearCustomApiUrlOverride,
  discoverLiveServerEndpoint,
  getApiBaseUrl,
  loginAccount,
  setApiBaseUrl,
} from '../services/controlPlaneApi';

function ExplodingChild(): never {
  throw new Error('Simulated render failure');
}

describe('RemoteX Desktop Shell (Phase 1)', () => {
  it('renders home screen matching the clean dashboard layout', async () => {
    render(<App />);
    expect(await screen.findByText(/Your secure remote workspace/i)).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /Connect to a Remote Device/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/not implemented yet/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('navigates to Devices dashboard showing device ID and connection status', async () => {
    render(<App />);
    const navDevices = await screen.findByRole('button', { name: /^Devices$/i });
    fireEvent.click(navDevices);

    expect(await screen.findByRole('heading', { name: /Device Dashboard/i })).toBeInTheDocument();
    expect(screen.getByTestId('device-id-display')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Connection Status/i })).toBeInTheDocument();
  });

  it('connect screen validates device ID and never fakes connection success', async () => {
    render(<App />);
    const remoteControlCard = await screen.findByRole('button', { name: /Remote Control/i });
    fireEvent.click(remoteControlCard);

    const input = await screen.findByLabelText(/9-Digit Device ID/i);
    fireEvent.change(input, { target: { value: '482 910 334' } });
    fireEvent.click(screen.getByRole('button', { name: /Request Connection/i }));

    await waitFor(() => {
      expect(screen.getByText(/NOT_IMPLEMENTED/i)).toBeInTheDocument();
    });
  });

  it('switches between light and dark themes in Settings', async () => {
    render(<App />);
    const navSettings = await screen.findByRole('button', { name: /^Settings$/i });
    fireEvent.click(navSettings);

    fireEvent.click(await screen.findByRole('button', { name: /Dark Theme/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: /Light Theme/i }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
  });

  it('renders ErrorBoundary fallback on child throw', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <ExplodingChild />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/Application Error/i);
    spy.mockRestore();
  });

  it('DeviceIdCard displays honest OS keystore, locked, unavailable, and revoked states', () => {
    const onRotate = vi.fn();
    const onRevoke = vi.fn();
    const onReprovision = vi.fn();

    const { rerender } = render(
      <DeviceIdCard
        identity={{
          previewDeviceId: '482910334',
          formattedDeviceId: '482 910 334',
          isPersistent: true,
          status: 'active',
          keyVersion: 2,
          fingerprintSha256: 'abcdef1234567890abcdef1234567890',
          storageBackend: 'macOS Apple Keychain',
          notice: 'Persistent Ed25519 v2 identity backed by macOS Apple Keychain.',
        }}
        onRotateKey={onRotate}
        onRevokeIdentity={onRevoke}
        onReprovisionIdentity={onReprovision}
      />,
    );
    expect(screen.getByTestId('device-identity-status')).toHaveTextContent('Active (OS Keystore)');
    expect(screen.getByText(/Ed25519 Key v2/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Rotate Key/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Revoke Device/i })).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Re-provision New Identity/i }),
    ).not.toBeInTheDocument();

    rerender(
      <DeviceIdCard
        identity={{
          previewDeviceId: '000000000',
          formattedDeviceId: '--- --- ---',
          isPersistent: false,
          status: 'keyring_locked',
          notice: 'Apple Keychain locked',
        }}
        onRotateKey={onRotate}
        onRevokeIdentity={onRevoke}
        onReprovisionIdentity={onReprovision}
      />,
    );
    expect(screen.getByTestId('device-identity-status')).toHaveTextContent('Keyring Locked');
    expect(screen.queryByRole('button', { name: /Rotate Key/i })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Re-provision New Identity/i }),
    ).not.toBeInTheDocument();

    rerender(
      <DeviceIdCard
        identity={{
          previewDeviceId: '482910334',
          formattedDeviceId: '482 910 334',
          isPersistent: false,
          status: 'revoked',
          notice: 'Revoked locally',
        }}
        onRotateKey={onRotate}
        onReprovisionIdentity={onReprovision}
      />,
    );
    expect(screen.getByTestId('device-identity-status')).toHaveTextContent('Revoked');
    expect(screen.queryByRole('button', { name: /Rotate Key/i })).not.toBeInTheDocument();
    const reprovisionBtn = screen.getByRole('button', { name: /Re-provision New Identity/i });
    expect(reprovisionBtn).toBeInTheDocument();
    fireEvent.click(reprovisionBtn);
    expect(onReprovision).toHaveBeenCalledTimes(1);
  });

  it('HostApprovalModal enforces least privilege defaults and emits explicit host decision', () => {
    const onApprove = vi.fn();
    const onReject = vi.fn();
    render(
      <HostApprovalModal
        request={{
          id: 'req-1',
          requesterPublicDeviceId: '555666777',
          requesterDeviceName: 'Support Laptop',
          requestedCapabilities: {
            view: true,
            control: true,
            clipboard: true,
            fileTransfer: true,
            multiMonitor: false,
          },
          status: 'pending',
          expiresAt: new Date(Date.now() + 60_000).toISOString(),
        }}
        onApprove={onApprove}
        onReject={onReject}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: /Approve Session/i }));
    expect(onApprove).toHaveBeenCalledWith({
      view: true,
      control: false,
      clipboard: false,
      fileTransfer: false,
      multiMonitor: false,
    });
  });

  it('Diagnostics screen separates measured facts from AI status and never invents unavailable metrics', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Account menu/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Health & Diagnostics/i }));

    expect(
      await screen.findByRole('heading', { name: /Device Health & AI Diagnostics/i }),
    ).toBeInTheDocument();
    expect(screen.getByText(/AI Provider Not Configured/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/I authorize RemoteX to inspect my minimal device health metrics/i),
    ).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: /Collect Local Health Snapshot/i }));
    const metricsCard = await screen.findByTestId('observed-health-metrics');
    expect(metricsCard).toHaveTextContent(/Unavailable/i);
    expect(screen.getByTestId('unavailable-metrics')).toHaveTextContent(/networkRttMs/i);
  });

  it('AccountScreen enforces minLength=10 on register vs 8 on login and DiagnosticsScreen omits unregistered deviceUuid', async () => {
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Account menu/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Account & Sign In/i }));

    const pwdInput = await screen.findByLabelText(/Password/i);
    expect(pwdInput).toHaveAttribute('minlength', '8');

    fireEvent.click(screen.getByRole('button', { name: /^Register$/i }));
    expect(pwdInput).toHaveAttribute('minlength', '10');
    expect(screen.getByText(/Minimum 10 characters required\./i)).toBeInTheDocument();

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            providerConfigured: false,
            providerName: 'disabled',
            modelName: 'none',
            notice: 'Disabled',
          }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 404,
        text: async () => JSON.stringify({ detail: 'Device not found.' }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            redactedQuestion: 'Why is screen sharing not working?',
            observedEvidence: [],
            ruleBasedCauses: [
              {
                cause: 'Screen Recording permission missing',
                confidence: 'high',
                knowledgeRef: 'kb-macos-tcc',
                supportingEvidence: 'No device telemetry',
              },
            ],
            resolutionPrompt: 'Check TCC',
            aiStatus: 'provider_not_configured',
            aiExplanation: null,
          }),
      } as Response);

    render(
      <DiagnosticsScreen
        systemInfo={{
          appName: 'RemoteX',
          appVersion: '0.1.0',
          runtimeMode: 'tauri',
          os: 'macos',
          arch: 'arm64',
          displayServer: 'unknown',
          platformCapabilities: {
            adapterName: 'macOS',
            os: 'macos',
            displayServer: 'unknown',
            capabilities: [],
            permissionsRequired: [],
            integrationNotes: [],
          },
        }}
        identity={{
          previewDeviceId: '482910334',
          formattedDeviceId: '482 910 334',
          isPersistent: true,
          status: 'active',
          deviceUuid: '11111111-1111-4111-8111-111111111111',
          notice: 'Local only',
        }}
        accessToken="mock-token"
      />,
    );

    fireEvent.change(screen.getByLabelText(/Describe your RemoteX issue/i), {
      target: { value: 'Why is screen sharing not working?' },
    });
    fireEvent.click(
      screen.getByLabelText(/I authorize RemoteX to inspect my minimal device health metrics/i),
    );
    fireEvent.click(screen.getByRole('button', { name: /Analyze Issue/i }));

    expect(await screen.findByText(/Screen Recording permission missing/i)).toBeInTheDocument();
    const retryBody = JSON.parse(String(fetchSpy.mock.calls[2]?.[1]?.body)) as Record<
      string,
      unknown
    >;
    expect(retryBody).not.toHaveProperty('deviceUuid');
    fetchSpy.mockRestore();
  });

  it('renders RemoteVideoCanvas and reports unavailable tier honestly when WebCodecs/WebGL2 are absent', () => {
    const onTier = vi.fn();
    const { container } = render(
      <RemoteVideoCanvas
        telemetry={{ captureMs: 1.5, encodeMs: 3.2, decodeMs: 2.1, renderMs: 0.8 }}
        onRendererSelected={onTier}
      />,
    );
    expect(screen.getByLabelText(/Remote desktop video surface/i)).toBeInTheDocument();
    expect(container.querySelector('[data-renderer-tier]')).toHaveAttribute(
      'data-renderer-tier',
      'unavailable',
    );
    expect(onTier).toHaveBeenCalledWith('unavailable');
    expect(screen.getByText(/enc:3\.2ms/i)).toBeInTheDocument();
  });

  it('captures authorized keyboard events on RemoteVideoCanvas only when inputEnabled is true', () => {
    const onInput = vi.fn();
    const { rerender } = render(<RemoteVideoCanvas inputEnabled={false} onInputEvent={onInput} />);
    const canvas = screen.getByLabelText(/Remote desktop video surface/i);
    fireEvent.keyDown(canvas, { code: 'KeyA' });
    expect(onInput).not.toHaveBeenCalled();

    rerender(<RemoteVideoCanvas inputEnabled={true} onInputEvent={onInput} />);
    fireEvent.keyDown(canvas, { code: 'KeyA', shiftKey: true });
    expect(onInput).toHaveBeenCalledWith(
      expect.objectContaining({ kind: 'keyboard', code: 'KeyA', pressed: true, shift: true }),
      true,
    );
  });

  it('maps pointer coordinates inside object-fit contain video rect and ignores black bars on click', () => {
    // 16:10 video (1600x1000) rendered inside wider 1000x500 container => 800x500 centered, 100px pillarbox each side
    const rect = { left: 0, top: 0, width: 1000, height: 500 };
    expect(mapPointerToVideoRect(50, 250, rect, 1600, 1000, false)).toBeNull();
    expect(mapPointerToVideoRect(950, 250, rect, 1600, 1000, false)).toBeNull();
    expect(mapPointerToVideoRect(100, 0, rect, 1600, 1000, false)).toEqual([0, 0]);
    expect(mapPointerToVideoRect(500, 250, rect, 1600, 1000, false)).toEqual([0.5, 0.5]);
    expect(mapPointerToVideoRect(900, 500, rect, 1600, 1000, false)).toEqual([1, 1]);
    expect(mapPointerToVideoRect(50, 250, rect, 1600, 1000, true)).toEqual([0, 0.5]);

    // 16:9 video (1600x900) inside taller 800x600 container => 800x450 centered, 75px letterbox top/bottom
    const tallRect = { left: 10, top: 20, width: 800, height: 600 };
    expect(mapPointerToVideoRect(410, 50, tallRect, 1600, 900, false)).toBeNull();
    expect(mapPointerToVideoRect(410, 95, tallRect, 1600, 900, false)).toEqual([0.5, 0]);
    expect(mapPointerToVideoRect(410, 545, tallRect, 1600, 900, false)).toEqual([0.5, 1]);
  });

  it('releases held keys and mouse buttons on canvas blur to prevent stuck keys', () => {
    const onInput = vi.fn();
    render(<RemoteVideoCanvas inputEnabled={true} displayId={2} onInputEvent={onInput} />);
    const canvas = screen.getByLabelText(/Remote desktop video surface/i) as HTMLCanvasElement;
    vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
      left: 0,
      top: 0,
      width: 800,
      height: 450,
      right: 800,
      bottom: 450,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    fireEvent.mouseDown(canvas, { clientX: 400, clientY: 225, button: 0 });
    fireEvent.keyDown(canvas, { code: 'ShiftLeft', shiftKey: true });
    onInput.mockClear();

    fireEvent.blur(canvas);

    expect(onInput).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'pointer',
        display_id: 2,
        button: 'left',
        pressed: false,
      }),
      true,
    );
    expect(onInput).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: 'keyboard',
        code: 'ShiftLeft',
        pressed: false,
        shift: false,
      }),
      true,
    );
  });

  it('derives exact RFC 6381 avc1 codec string from AVCDecoderConfigurationRecord', () => {
    expect(avccCodecString(new Uint8Array([0x01, 0x4d, 0x40, 0x32, 0xff, 0xe1, 0x00]))).toBe(
      'avc1.4d4032',
    );
    expect(avccCodecString(new Uint8Array([0x01, 0x64, 0x00, 0x2a, 0xff, 0xe1, 0x00]))).toBe(
      'avc1.64002a',
    );
    expect(avccCodecString(new Uint8Array([0x01, 0x4d]))).toBe('avc1.4d002a');
  });

  it('AddressBookScreen exposes Connect button and HistoryScreen exposes Refresh and Reconnect', async () => {
    const onConnect = vi.fn();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            items: [
              {
                id: 'ab-1',
                targetPublicDeviceId: '645545974',
                alias: 'MacBook Neo',
                presenceState: 'online',
                lastConnectedAt: null,
              },
            ],
          }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            items: [
              {
                sessionId: 'sess-1',
                viewerPublicDeviceId: '360180634',
                hostPublicDeviceId: '645545974',
                status: 'ended',
                startedAt: '2026-12-20T10:00:00.000Z',
                durationMs: 12000,
              },
            ],
          }),
      } as Response);

    const { unmount } = render(<AddressBookScreen accessToken="tok" onConnectDevice={onConnect} />);
    const connectBtn = await screen.findByRole('button', { name: /^Connect$/i });
    fireEvent.click(connectBtn);
    expect(onConnect).toHaveBeenCalledWith('645545974');
    unmount();

    onConnect.mockClear();
    render(
      <HistoryScreen accessToken="tok" localDeviceId="645 545 974" onConnectDevice={onConnect} />,
    );
    expect(await screen.findByRole('button', { name: /^Refresh$/i })).toBeInTheDocument();
    const reconnectBtn = await screen.findByRole('button', { name: /^Reconnect$/i });
    fireEvent.click(reconnectBtn);
    expect(onConnect).toHaveBeenCalledWith('360180634');

    fetchSpy.mockRestore();
  });

  it('AddressBookScreen exposes Connect button and HistoryScreen exposes Refresh and Reconnect', async () => {
    const onConnect = vi.fn();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            items: [
              {
                id: 'ab-1',
                targetPublicDeviceId: '645545974',
                alias: 'MacBook Neo',
                presenceState: 'online',
                lastConnectedAt: null,
              },
            ],
          }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            items: [
              {
                sessionId: 'sess-1',
                viewerPublicDeviceId: '360180634',
                hostPublicDeviceId: '645545974',
                status: 'ended',
                startedAt: '2026-12-20T10:00:00.000Z',
                durationMs: 12000,
              },
            ],
          }),
      } as Response);

    const { unmount } = render(<AddressBookScreen accessToken="tok" onConnectDevice={onConnect} />);
    const connectBtn = await screen.findByRole('button', { name: /^Connect$/i });
    fireEvent.click(connectBtn);
    expect(onConnect).toHaveBeenCalledWith('645545974');
    unmount();

    onConnect.mockClear();
    render(
      <HistoryScreen accessToken="tok" localDeviceId="645 545 974" onConnectDevice={onConnect} />,
    );
    expect(await screen.findByRole('button', { name: /^Refresh$/i })).toBeInTheDocument();
    const reconnectBtn = await screen.findByRole('button', { name: /^Reconnect$/i });
    fireEvent.click(reconnectBtn);
    expect(onConnect).toHaveBeenCalledWith('360180634');

    fetchSpy.mockRestore();
  });

  it('supports Home remote connect box, account menu theme toggle, and Devices modal', async () => {
    render(<App />);
    expect(await screen.findByTestId('home-device-id')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Your Devices & Recent/i })).toBeInTheDocument();
    expect(screen.getByText(/My Devices \(1\)/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Recent Sessions/i })).toBeInTheDocument();

    const favTab = screen.getByRole('tab', { name: /^Favorites$/i });
    fireEvent.click(favTab);
    expect(favTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/No favorite devices yet/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: /^All$/i }));

    const listBtn = screen.getByRole('button', { name: /List view/i });
    const gridBtn = screen.getByRole('button', { name: /Grid view/i });
    fireEvent.click(listBtn);
    expect(listBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(gridBtn);
    expect(gridBtn).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(screen.getByRole('button', { name: /Account menu/i }));
    const themeBtn = screen.getByRole('menuitem', { name: /Toggle color theme/i });
    fireEvent.click(themeBtn);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');

    const remoteInput = screen.getByLabelText(/Enter Remote ID/i);
    fireEvent.change(remoteInput, { target: { value: '645545974' } });
    expect(remoteInput).toHaveValue('645 545 974');
    fireEvent.click(screen.getByRole('button', { name: /^Connect$/i }));

    expect(await screen.findByLabelText(/9-Digit Device ID/i)).toHaveValue('645 545 974');
  });

  it('guides users through macOS permissions with honest Open Settings and Relaunch flow', async () => {
    const onAllow = vi.fn().mockResolvedValue(undefined);
    const onOpenSettings = vi.fn().mockResolvedValue(undefined);
    const onRefresh = vi.fn().mockResolvedValue(undefined);
    const onRelaunch = vi.fn().mockResolvedValue(undefined);
    const onDismiss = vi.fn();

    const { rerender } = render(
      <PermissionOnboardingModal
        permissions={[
          {
            id: 'macos_screen_recording',
            label: 'macOS Screen Recording (TCC)',
            granted: false,
            detail: 'Screen recording required.',
          },
          {
            id: 'macos_accessibility',
            label: 'macOS Accessibility (TCC)',
            granted: false,
            detail: 'Accessibility required.',
          },
        ]}
        onAllowPermission={onAllow}
        onOpenSettings={onOpenSettings}
        onRefresh={onRefresh}
        onRelaunch={onRelaunch}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(screen.getByText('Enable Incoming Access on This Mac')).toBeInTheDocument();
    expect(screen.getByText('Screen Recording')).toBeInTheDocument();
    expect(screen.getByText('Accessibility Control')).toBeInTheDocument();
    expect(screen.getByText('0 of 2 Allowed')).toBeInTheDocument();
    expect(screen.getByText(/same as AnyDesk/i)).toBeInTheDocument();

    const openButtons = screen.getAllByRole('button', { name: /^Open Settings$/i });
    expect(openButtons).toHaveLength(2);
    fireEvent.click(openButtons[0]);
    await waitFor(() => expect(onAllow).toHaveBeenCalledWith('macos_screen_recording'));
    expect(await screen.findByText(/Already ON in Settings\?/i)).toBeInTheDocument();

    const relaunchBtn = screen.getByRole('button', { name: /Relaunch RemoteX/i });
    fireEvent.click(relaunchBtn);
    await waitFor(() => expect(onRelaunch).toHaveBeenCalledTimes(1));

    rerender(
      <PermissionOnboardingModal
        permissions={[
          {
            id: 'macos_screen_recording',
            label: 'macOS Screen Recording (TCC)',
            granted: true,
            detail: 'Screen recording required.',
          },
          {
            id: 'macos_accessibility',
            label: 'macOS Accessibility (TCC)',
            granted: true,
            detail: 'Accessibility required.',
          },
        ]}
        onAllowPermission={onAllow}
        onOpenSettings={onOpenSettings}
        onRefresh={onRefresh}
        onRelaunch={onRelaunch}
        onDismiss={onDismiss}
      />,
    );

    expect(screen.getByText('2 of 2 Allowed')).toBeInTheDocument();
    expect(screen.getByText(/All Permissions Granted!/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Continue to RemoteX/i }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('auto-discovers the live server endpoint and retries once on dead tunnel errors', async () => {
    window.localStorage.clear();
    clearCustomApiUrlOverride();
    setApiBaseUrl('https://old-expired-tunnel.trycloudflare.com/api/v1');

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          apiBaseUrl: 'https://fresh-live-tunnel.trycloudflare.com/api/v1',
          wsUrl: 'wss://fresh-live-tunnel.trycloudflare.com/v1/ws',
          updatedAt: '2027-01-02T12:00:00.000Z',
        }),
      } as Response);

    const discovered = await discoverLiveServerEndpoint();
    expect(discovered?.apiBaseUrl).toBe('https://fresh-live-tunnel.trycloudflare.com/api/v1');
    expect(getApiBaseUrl()).toBe('https://fresh-live-tunnel.trycloudflare.com/api/v1');

    // Manual override blocks passive auto-discovery unless forced.
    setApiBaseUrl('http://127.0.0.1:4000/api/v1', { manual: true });
    expect(await discoverLiveServerEndpoint()).toBeNull();
    expect(getApiBaseUrl()).toBe('http://127.0.0.1:4000/api/v1');

    // Clearing override allows self-healing retry when the saved tunnel URL fails.
    clearCustomApiUrlOverride();
    setApiBaseUrl('https://dead-tunnel.trycloudflare.com/api/v1');
    fetchSpy
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          apiBaseUrl: 'https://recovered-tunnel.trycloudflare.com/api/v1',
          wsUrl: 'wss://recovered-tunnel.trycloudflare.com/v1/ws',
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        text: async () =>
          JSON.stringify({
            user: { id: 'u1', email: 'test@remotex.io', displayName: 'Test' },
            session: { accessToken: 'tok', refreshToken: 'ref', expiresAt: 9999999999 },
          }),
      } as Response);

    const loginRes = await loginAccount('test@remotex.io', 'password123');
    expect(loginRes.user.email).toBe('test@remotex.io');
    expect(getApiBaseUrl()).toBe('https://recovered-tunnel.trycloudflare.com/api/v1');

    fetchSpy.mockRestore();
    window.localStorage.clear();
  });
});
