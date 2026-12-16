import React from 'react';
import { StyleSheet, View } from 'react-native';
import type { AppTheme } from '../theme';

interface BrandLogoProps {
  size?: number;
  theme: AppTheme;
}

/**
 * Custom geometric Free Walls brand mark: a framed wallpaper/viewfinder
 * silhouette with a two-tone horizon peak and sun/aperture dot.
 */
export function BrandLogo({ size = 34, theme }: BrandLogoProps) {
  const outerRadius = Math.round(size * 0.27);
  const frameWidth = Math.round(size * 0.56);
  const frameHeight = Math.round(size * 0.68);
  const frameRadius = Math.max(3, Math.round(size * 0.1));
  const strokeWidth = Math.max(1.4, size * 0.045);

  const innerInset = Math.max(2, Math.round(size * 0.06));
  const innerW = frameWidth - innerInset * 2;
  const innerH = frameHeight - innerInset * 2;

  const sunSize = Math.max(4, Math.round(innerW * 0.24));
  const peakLarge = Math.round(innerW * 0.85);
  const peakSmall = Math.round(innerW * 0.62);

  const bgColor = theme.isDark ? '#18181B' : '#09090B';
  const borderColor = theme.isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(9, 9, 11, 0.12)';
  const frameBorderColor = '#FAFAFA';
  const skyBg = '#27272A';
  const peakFront = '#FAFAFA';
  const peakBack = '#A1A1AA';

  return (
    <View
      accessibilityLabel="Free Walls logo"
      style={[
        styles.badge,
        {
          width: size,
          height: size,
          borderRadius: outerRadius,
          backgroundColor: bgColor,
          borderColor,
        },
      ]}
    >
      <View
        style={[
          styles.frame,
          {
            width: frameWidth,
            height: frameHeight,
            borderRadius: frameRadius,
            borderWidth: strokeWidth,
            borderColor: frameBorderColor,
            padding: innerInset,
          },
        ]}
      >
        <View
          style={[
            styles.viewport,
            {
              backgroundColor: skyBg,
              borderRadius: Math.max(1, frameRadius - 2),
            },
          ]}
        >
          {/* Aperture / Sun */}
          <View
            style={{
              position: 'absolute',
              top: Math.round(innerH * 0.16),
              right: Math.round(innerW * 0.18),
              width: sunSize,
              height: sunSize,
              borderRadius: sunSize / 2,
              backgroundColor: peakFront,
            }}
          />

          {/* Secondary Horizon Peak */}
          <View
            style={{
              position: 'absolute',
              bottom: -Math.round(peakSmall * 0.56),
              right: -Math.round(peakSmall * 0.12),
              width: peakSmall,
              height: peakSmall,
              backgroundColor: peakBack,
              transform: [{ rotate: '45deg' }],
            }}
          />

          {/* Primary Horizon Peak */}
          <View
            style={{
              position: 'absolute',
              bottom: -Math.round(peakLarge * 0.54),
              left: -Math.round(peakLarge * 0.18),
              width: peakLarge,
              height: peakLarge,
              backgroundColor: peakFront,
              transform: [{ rotate: '45deg' }],
            }}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#09090B',
  },
  viewport: {
    width: '100%',
    height: '100%',
    overflow: 'hidden',
    position: 'relative',
  },
});
