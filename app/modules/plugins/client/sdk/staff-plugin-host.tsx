/**
 * Mounted once by the milo layout around the whole shell. Provides the SDK
 * bindings to every plugin surface and keeps the session monitor in step with
 * the user the layout loader names.
 */
import { staffPluginHostBindings } from './plugin-sdk-bindings';
import { getPluginSessionMonitor } from './plugin-session';
import { PortalPluginHostProvider } from '@datum-cloud/portal-plugin-sdk/host';
import { useEffect, useRef, type ReactNode } from 'react';
import { useRevalidator } from 'react-router';

export function StaffPluginHost({
  userName,
  children,
}: {
  /** The signed-in user's name from the layout loader, if it has a User record. */
  userName: string | undefined;
  children: ReactNode;
}) {
  const revalidator = useRevalidator();
  const revalidate = useRef(revalidator.revalidate);
  useEffect(() => {
    revalidate.current = revalidator.revalidate;
  });

  useEffect(() => {
    const monitor = getPluginSessionMonitor();
    // Another user or no user: re-run the layout loader, which signs the
    // browser in again or redraws the shell for the new user.
    monitor.setOnSessionLost(() => void revalidate.current());
    return () => monitor.setOnSessionLost(undefined);
  }, []);

  useEffect(() => {
    getPluginSessionMonitor().setUser(userName ?? null);
  }, [userName]);

  return (
    <PortalPluginHostProvider bindings={staffPluginHostBindings}>
      {children}
    </PortalPluginHostProvider>
  );
}
