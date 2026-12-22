"use client";

import { useMemo } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronRight } from "lucide-react";

import { Logo, LogoMark } from "@/components/brand/logo";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  NAVIGATION,
  SETTINGS_ENTRY,
  isActivePath,
} from "@/lib/navigation";
import type { NavEntry } from "@/lib/navigation";

export interface SidebarProps {
  /** `module:action` strings from the server's permission matrix. */
  permissions: string[];
  organizationName: string;
}

export function AppSidebar({ permissions, organizationName }: SidebarProps) {
  const pathname = usePathname();
  const { state, isMobile, setOpenMobile } = useSidebar();
  const granted = useMemo(() => new Set(permissions), [permissions]);

  const canView = (module: string, action = "view") =>
    granted.has(`${module}:${action}`);

  /** Hide what the role cannot see — the server rejects it anyway. */
  const visible = useMemo(
    () =>
      NAVIGATION.reduce<NavEntry[]>((acc, entry) => {
        if (entry.kind === "link") {
          if (canView(entry.module, entry.action ?? "view")) acc.push(entry);
          return acc;
        }

        const items = entry.items.filter((item) =>
          canView(item.module, item.action ?? "view"),
        );
        if (items.length > 0) acc.push({ ...entry, items });
        return acc;
      }, []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [granted],
  );

  const closeOnMobile = () => {
    if (isMobile) setOpenMobile(false);
  };

  return (
    <Sidebar collapsible="icon" className="border-r">
      <SidebarHeader className="h-14 justify-center px-3">
        <Link
          href="/home"
          onClick={closeOnMobile}
          className="flex items-center gap-2.5 overflow-hidden rounded-md focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:outline-none"
          title={organizationName}
        >
          {state === "collapsed" && !isMobile ? (
            <LogoMark className="size-7 shrink-0" />
          ) : (
            <Logo />
          )}
        </Link>
      </SidebarHeader>

      <SidebarContent className="scrollbar-thin">
        <SidebarGroup className="py-1">
          <SidebarGroupContent>
            <SidebarMenu>
              {visible.map((entry) => {
                if (entry.kind === "link") {
                  const active = isActivePath(pathname, entry.href);
                  return (
                    <SidebarMenuItem key={entry.href}>
                      <SidebarMenuButton
                        asChild
                        isActive={active}
                        tooltip={entry.title}
                      >
                        <Link href={entry.href} onClick={closeOnMobile}>
                          <entry.icon aria-hidden="true" />
                          <span>{entry.title}</span>
                        </Link>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  );
                }

                const groupActive = entry.items.some((item) =>
                  isActivePath(pathname, item.href),
                );

                return (
                  <Collapsible
                    key={entry.title}
                    asChild
                    defaultOpen={groupActive}
                    className="group/collapsible"
                  >
                    <SidebarMenuItem>
                      <CollapsibleTrigger asChild>
                        <SidebarMenuButton
                          tooltip={entry.title}
                          isActive={groupActive}
                        >
                          <entry.icon aria-hidden="true" />
                          <span>{entry.title}</span>
                          <ChevronRight
                            aria-hidden="true"
                            className="ml-auto transition-transform duration-200 group-data-[state=open]/collapsible:rotate-90"
                          />
                        </SidebarMenuButton>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <SidebarMenuSub>
                          {entry.items.map((item) => (
                            <SidebarMenuSubItem key={item.href}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={
                                  pathname === item.href ||
                                  (item.href !== entry.href &&
                                    isActivePath(pathname, item.href))
                                }
                              >
                                <Link href={item.href} onClick={closeOnMobile}>
                                  <span>{item.title}</span>
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ))}
                        </SidebarMenuSub>
                      </CollapsibleContent>
                    </SidebarMenuItem>
                  </Collapsible>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        {canView(SETTINGS_ENTRY.module) ? (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={isActivePath(pathname, SETTINGS_ENTRY.href)}
                tooltip={SETTINGS_ENTRY.title}
              >
                <Link href={SETTINGS_ENTRY.href} onClick={closeOnMobile}>
                  <SETTINGS_ENTRY.icon aria-hidden="true" />
                  <span>{SETTINGS_ENTRY.title}</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        ) : null}
      </SidebarFooter>

      <SidebarRail />
    </Sidebar>
  );
}
