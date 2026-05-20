'use client'

import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth'
import { auth } from '@/lib/firebase'

interface User {
  id: string
  email: string
  name: string
  photoURL?: string | null
  kyc: string
  createdAt: string
  portfolio: Record<string, { amount: number; avgBuy: number }>
  transactions: unknown[]
  isGoogleUser?: boolean
}

interface AuthContextType {
  user: User | null
  login: (email: string, password: string) => Promise<User>
  loginWithGoogle: () => Promise<User>
  signup: (email: string, password: string, name: string) => Promise<User>
  logout: () => void
  loading: boolean
  googleEnabled: boolean
}

const AuthContext = createContext<AuthContextType | null>(null)

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string
            scope: string
            callback: (response: { access_token?: string; error?: string }) => void
          }) => { requestAccessToken: () => void }
        }
      }
    }
  }
}

function loadGisScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') { reject(new Error('No window')); return }
    if (window.google?.accounts) { resolve(); return }
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]')
    if (existing) {
      existing.addEventListener('load', () => resolve())
      existing.addEventListener('error', () => reject(new Error('GIS script failed to load')))
      return
    }
    const script = document.createElement('script')
    script.src = 'https://accounts.google.com/gsi/client'
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('Failed to load Google Identity Services'))
    document.head.appendChild(script)
  })
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(() => {
    if (typeof window === 'undefined') return null
    try {
      const s = localStorage.getItem('369x_user')
      return s ? JSON.parse(s) : null
    } catch {
      return null
    }
  })
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    try {
      const s = localStorage.getItem('369x_user')
      if (s) setUser(JSON.parse(s))
    } catch {
      // ignore
    }
    setLoading(false)
  }, [])

  const googleEnabled = auth !== null && !!process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID

  const loginWithGoogle = async (): Promise<User> => {
    if (!auth) {
      throw new Error('Google sign-in is not configured. Please contact support.')
    }
    const clientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID
    if (!clientId) {
      throw new Error('Google Client ID is not configured. Please contact support.')
    }

    await loadGisScript()

    const accessToken = await new Promise<string>((resolve, reject) => {
      const tokenClient = window.google!.accounts.oauth2.initTokenClient({
        client_id: clientId,
        scope: 'email profile openid',
        callback: (response) => {
          if (response.error || !response.access_token) {
            reject(new Error(response.error ?? 'No access token returned'))
          } else {
            resolve(response.access_token)
          }
        },
      })
      tokenClient.requestAccessToken()
    })

    const credential = GoogleAuthProvider.credential(null, accessToken)
    const result = await signInWithCredential(auth, credential)
    const firebaseUser = result.user

    const existingUsers: Record<string, User & { password?: string }> = JSON.parse(
      localStorage.getItem('369x_users') || '{}'
    )
    const key = firebaseUser.email?.toLowerCase() ?? firebaseUser.uid

    let appUser: User
    if (existingUsers[key]) {
      const { password: _, ...safe } = existingUsers[key]
      appUser = safe
    } else {
      appUser = {
        id: firebaseUser.uid,
        email: firebaseUser.email ?? '',
        name: firebaseUser.displayName ?? 'Google User',
        photoURL: firebaseUser.photoURL,
        kyc: 'pending',
        createdAt: new Date().toISOString().split('T')[0],
        portfolio: { USDT: { amount: 0, avgBuy: 1 } },
        transactions: [],
        isGoogleUser: true,
      }
      existingUsers[key] = appUser
      localStorage.setItem('369x_users', JSON.stringify(existingUsers))
    }

    setUser(appUser)
    localStorage.setItem('369x_user', JSON.stringify(appUser))
    return appUser
  }

  const signup = async (email: string, password: string, name: string): Promise<User> => {
    const existingUsers = JSON.parse(localStorage.getItem('369x_users') || '{}')
    if (existingUsers[email.toLowerCase()]) {
      throw new Error('Account already exists with this email')
    }

    const newUser: User & { password?: string } = {
      id: 'usr_' + Date.now(),
      email,
      name,
      kyc: 'pending',
      createdAt: new Date().toISOString().split('T')[0],
      portfolio: { USDT: { amount: 0, avgBuy: 1 } },
      transactions: [],
    }

    existingUsers[email.toLowerCase()] = { ...newUser, password }
    localStorage.setItem('369x_users', JSON.stringify(existingUsers))

    setUser(newUser)
    localStorage.setItem('369x_user', JSON.stringify(newUser))
    return newUser
  }

  const login = async (email: string, password: string): Promise<User> => {
    const existingUsers = JSON.parse(localStorage.getItem('369x_users') || '{}')
    const found = existingUsers[email.toLowerCase()]

    if (!found || found.password !== password) {
      throw new Error('Invalid email or password')
    }

    const { password: _, ...safeUser } = found
    setUser(safeUser)
    localStorage.setItem('369x_user', JSON.stringify(safeUser))
    return safeUser
  }

  const logout = () => {
    setUser(null)
    localStorage.removeItem('369x_user')
    localStorage.removeItem('kyc_completed')
  }

  return (
    <AuthContext.Provider value={{ user, login, loginWithGoogle, signup, logout, loading, googleEnabled }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}
