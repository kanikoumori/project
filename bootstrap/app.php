<?php

use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->replace(
            \Illuminate\Foundation\Http\Middleware\TrimStrings::class,
            \App\Http\Middleware\PreserveBlockTrimStrings::class
        );

        $middleware->replace(
            \Illuminate\Foundation\Http\Middleware\ConvertEmptyStringsToNull::class,
            \App\Http\Middleware\PreserveBlockEmptyStrings::class
        );
    })

    ->withExceptions(function (Exceptions $exceptions): void {
        $isBlockApi = static function (
            \Illuminate\Http\Request $request
        ): bool {
            return (
                $request->isMethod('GET') &&
                $request->is('pages/*/blocks')
            ) || (
                $request->isMethod('POST') &&
                $request->is('pages/*/blocks/bulk')
            );
        };

        $exceptions->render(function (
            \Illuminate\Auth\AuthenticationException $e,
            \Illuminate\Http\Request $request
        ) use ($isBlockApi) {
            if (!$isBlockApi($request)) {
                return null;
            }

            return response()->json([
                'success' => false,
                'code' => 'UNAUTHENTICATED',
                'message' => 'ログインが必要です。',
            ], 401);
        });

        $exceptions->render(function (
            \Illuminate\Validation\ValidationException $e,
            \Illuminate\Http\Request $request
        ) use ($isBlockApi) {
            if (!$isBlockApi($request)) {
                return null;
            }

            $payload = json_decode($request->getContent());
            $code = 'VALIDATION_ERROR';

            if (
                $request->isJson() &&
                is_object($payload) &&
                is_int($payload->schema_version ?? null) &&
                $payload->schema_version !== 1 &&
                array_key_exists('schema_version', $e->errors())
            ) {
                $code = 'SCHEMA_VERSION_UNSUPPORTED';
            }

            return response()->json([
                'success' => false,
                'code' => $code,
                'message' => $e->getMessage(),
                'errors' => $e->errors(),
            ], 422);
        });

        $exceptions->render(function (
            \Symfony\Component\HttpKernel\Exception\HttpExceptionInterface $e,
            \Illuminate\Http\Request $request
        ) use ($isBlockApi) {
            if (!$isBlockApi($request)) {
                return null;
            }

            $status = $e->getStatusCode();

            $error = match ($status) {
                401 => [
                    'UNAUTHENTICATED',
                    'ログインが必要です。',
                ],
                403 => [
                    'FORBIDDEN',
                    'この操作を実行する権限がありません。',
                ],
                404 => [
                    'NOT_FOUND',
                    '対象のデータが見つかりません。',
                ],
                419 => [
                    'CSRF_TOKEN_MISMATCH',
                    'セッションの有効性を確認してください。',
                ],
                500 => [
                    'INTERNAL_SERVER_ERROR',
                    'サーバー内部でエラーが発生しました。',
                ],
                default => null,
            };

            if ($error === null) {
                return null;
            }

            return response()->json([
                'success' => false,
                'code' => $error[0],
                'message' => $error[1],
            ], $status, $e->getHeaders());
        });

        $exceptions->render(function (
            \Throwable $e,
            \Illuminate\Http\Request $request
        ) use ($isBlockApi) {
            if (
                !$isBlockApi($request) ||
                $e instanceof \Symfony\Component\HttpKernel\Exception\HttpExceptionInterface ||
                $e instanceof \Illuminate\Http\Exceptions\HttpResponseException ||
                $e instanceof \Illuminate\Validation\ValidationException ||
                $e instanceof \Illuminate\Auth\AuthenticationException
            ) {
                return null;
            }

            return response()->json([
                'success' => false,
                'code' => 'INTERNAL_SERVER_ERROR',
                'message' => 'サーバー内部でエラーが発生しました。',
            ], 500);
        });
    })->create();
