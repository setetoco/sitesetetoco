'use client'

import { reloadTo, useJoinGuestCart } from '@/components/Cart/useJoinGuestCart'
import { FormError } from '@/components/forms/FormError'
import { FormItem } from '@/components/forms/FormItem'
import { Message } from '@/components/Message'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useAuth } from '@/providers/Auth'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { getSafeRedirect } from 'payload/shared'
import React, { useCallback } from 'react'
import { useForm } from 'react-hook-form'

type FormData = {
  email: string
  password: string
}

export const LoginForm: React.FC = () => {
  const searchParams = useSearchParams()
  const allParams = searchParams.toString() ? `?${searchParams.toString()}` : ''
  const redirect = getSafeRedirect({
    fallbackTo: '/account',
    redirectTo: searchParams.get('redirect') ?? '',
  })
  const { login } = useAuth()
  const joinGuestCart = useJoinGuestCart()
  const [error, setError] = React.useState<null | string>(null)

  const {
    formState: { errors, isSubmitting },
    handleSubmit,
    register,
  } = useForm<FormData>()

  const onSubmit = useCallback(
    async (data: FormData) => {
      let user: Awaited<ReturnType<typeof login>>
      try {
        user = await login(data)
      } catch (_) {
        setError('There was an error with the credentials provided. Please try again.')
        return
      }
      // O carrinho de convidado deste aparelho vai para a conta (os avisos são da tela nova, 3.6).
      // Falhou: a conta já entrou, e a página seguinte abre o carrinho dela.
      await joinGuestCart(user.id).catch(() => undefined)
      // Página inteira: o provider do carrinho monta de novo, com o carrinho da conta.
      reloadTo(redirect)
    },
    [login, joinGuestCart, redirect],
  )

  return (
    <form className="" onSubmit={handleSubmit(onSubmit)}>
      <Message className="classes.message" error={error} />
      <div className="flex flex-col gap-8">
        <FormItem>
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            type="email"
            {...register('email', { required: 'Email is required.' })}
          />
          {errors.email && <FormError message={errors.email.message} />}
        </FormItem>

        <FormItem>
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            {...register('password', { required: 'Please provide a password.' })}
          />
          {errors.password && <FormError message={errors.password.message} />}
        </FormItem>

        <div className="text-texto-secundario mb-6 prose prose-a:hover:text-primary">
          <p>
            Forgot your password?{' '}
            <Link href={`/forgot-password${allParams}`}>Click here to reset it</Link>
          </p>
        </div>
      </div>

      <div className="flex gap-4 justify-between">
        <Button asChild variant="outline" size="lg">
          <Link href={`/create-account${allParams}`} className="grow max-w-[50%]">
            Create an account
          </Link>
        </Button>
        <Button className="grow" disabled={isSubmitting} size="lg" type="submit" variant="default">
          {isSubmitting ? 'Processing' : 'Continue'}
        </Button>
      </div>
    </form>
  )
}
