<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Models\Page;
use App\Models\Site;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class ImageApiTest extends TestCase
{
    use RefreshDatabase;

    private const PNG =
        'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR4nGMUT1nFwMDAxMDAwMDAAAANUwEpKxhAwwAAAABJRU5ErkJggg==';

    private const GIF =
        'R0lGODdhAgACAIEAABdkqgAAAAAAAAAAACwAAAAAAgACAAAIBgABCAQQEAA7';

    private const WEBP =
        'UklGRjoAAABXRUJQVlA4IC4AAADwAQCdASoCAAIAAUAmJaACdLoB+AAETAAA/vDXA/89M15g/yc/+bArmufc0AAA';

    private const JPEG =
        '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDlKKKK+rPmD//Z';

    private function fixture(): array
    {
        $owner = User::factory()->create();
        $other = User::factory()->create();

        $site = Site::create([
            'user_id' => $owner->id,
            'title' => 'Image test site',
            'slug' => 'image-test-site',
            'status' => 'draft',
        ]);

        $page = Page::create([
            'site_id' => $site->id,
            'title' => 'Image test page',
            'slug' => 'image-test-page',
            'sort_order' => 0,
            'is_home' => true,
            'status' => 'draft',
        ]);

        return [$owner, $other, $site, $page];
    }

    private function upload(Site $site, array $files, array $fields = [])
    {
        return $this->call(
            'POST',
            "/sites/{$site->id}/images",
            $fields,
            [],
            $files,
            [
                'CONTENT_TYPE' => 'multipart/form-data; boundary=test',
                'HTTP_ACCEPT' => 'application/json',
            ]
        );
    }

    private function png(): string
    {
        return base64_decode(self::PNG, true);
    }

    private function file(string $bytes, string $name = 'image.png')
    {
        return UploadedFile::fake()->createWithContent($name, $bytes);
    }

    private function paddedPng(int $size): string
    {
        $png = $this->png();

        $data = "Comment\0" . str_repeat(
            'x',
            $size - strlen($png) - 12 - 8
        );

        $chunk = 'tEXt' . $data;

        $result = substr($png, 0, -12)
            . pack('N', strlen($data))
            . $chunk
            . pack('N', crc32($chunk))
            . substr($png, -12);

        $this->assertSame($size, strlen($result));

        return $result;
    }

    public static function supportedImages(): array
    {
        return [
            'PNG' => ['image.png', 'image/png', self::PNG],
            'JPEG' => ['image.jpg', 'image/jpeg', self::JPEG],
            'GIF' => ['image.gif', 'image/gif', self::GIF],
            'WebP' => ['image.webp', 'image/webp', self::WEBP],
        ];
    }

    #[DataProvider('supportedImages')]
    public function test_upload_and_download_preserve_exact_bytes(
        string $name,
        string $mime,
        string $encoded
    ): void {
        [$owner, , $site, $page] = $this->fixture();

        $bytes = base64_decode($encoded, true);
        $beforeRevision = $page->fresh()->revision;

        $this->actingAs($owner);

        $result = $this->upload($site, [
            'file' => $this->file($bytes, $name),
        ])->assertCreated();

        $id = $result->json('id');

        $result->assertExactJson([
            'id' => $id,
            'site_id' => $site->id,
            'filename' => $name,
            'mime_type' => $mime,
            'file_size' => strlen($bytes),
            'url' => "/images/{$id}",
        ]);

        $this->assertDatabaseCount('images', 1);
        $this->assertDatabaseHas('images', [
            'id' => $id,
            'site_id' => $site->id,
            'mime_type' => $mime,
            'file_size' => strlen($bytes),
        ]);

        $download = $this->get("/images/{$id}")
            ->assertOk()
            ->assertHeader('Content-Type', $mime)
            ->assertHeader('X-Content-Type-Options', 'nosniff');

        $this->assertStringContainsString(
            'no-store',
            $download->headers->get('Cache-Control')
        );

        $this->assertSame($bytes, $download->getContent());
        $this->assertSame($beforeRevision, $page->fresh()->revision);
    }

    public function test_exact_five_mib_is_allowed(): void
    {
        [$owner, , $site] = $this->fixture();

        $bytes = $this->paddedPng(5242880);

        $this->actingAs($owner);

        $result = $this->upload($site, [
            'file' => $this->file($bytes),
        ])->assertCreated()
            ->assertJsonPath('file_size', 5242880);

        $download = $this->get($result->json('url'))->assertOk();

        $this->assertSame(
            hash('sha256', $bytes),
            hash('sha256', $download->getContent())
        );
    }

    public function test_over_five_mib_is_rejected(): void
    {
        [$owner, , $site] = $this->fixture();

        $this->actingAs($owner);

        $this->upload($site, [
            'file' => $this->file($this->paddedPng(5242881)),
        ])->assertStatus(422)
            ->assertJsonPath('code', 'IMAGE_TOO_LARGE');

        $this->assertDatabaseCount('images', 0);
    }

    public static function invalidImages(): array
    {
        return [
            'plain text' => ['not an image', 'fake.png'],
            'svg' => ['<svg xmlns="http://www.w3.org/2000/svg"/>', 'fake.png'],
            'empty' => ['', 'empty.png'],
            'broken PNG' => ["\x89PNG\r\n\x1a\n", 'broken.png'],
        ];
    }

    #[DataProvider('invalidImages')]
    public function test_invalid_content_is_rejected(
        string $bytes,
        string $name
    ): void {
        [$owner, , $site] = $this->fixture();

        $this->actingAs($owner);

        $this->upload($site, [
            'file' => $this->file($bytes, $name),
        ])->assertStatus(422)
            ->assertJsonPath('code', 'INVALID_IMAGE_TYPE');

        $this->assertDatabaseCount('images', 0);
    }

    public function test_missing_file_is_rejected(): void
    {
        [$owner, , $site] = $this->fixture();

        $this->actingAs($owner);

        $this->upload($site, [])
            ->assertStatus(422)
            ->assertJsonPath('code', 'VALIDATION_ERROR');

        $this->assertDatabaseCount('images', 0);
    }

    public function test_multiple_files_are_rejected(): void
    {
        [$owner, , $site] = $this->fixture();

        $this->actingAs($owner);

        $this->upload($site, [
            'file' => [
                $this->file($this->png()),
                $this->file($this->png()),
            ],
        ])->assertStatus(422);

        $this->assertDatabaseCount('images', 0);
    }

    public function test_extra_form_fields_are_rejected(): void
    {
        [$owner, , $site] = $this->fixture();

        $this->actingAs($owner);

        $this->upload(
            $site,
            ['file' => $this->file($this->png())],
            ['site_id' => 123]
        )->assertStatus(422);

        $this->assertDatabaseCount('images', 0);
    }

    public function test_json_upload_is_rejected(): void
    {
        [$owner, , $site] = $this->fixture();

        $this->actingAs($owner)
            ->postJson("/sites/{$site->id}/images", [
                'file' => self::PNG,
            ])->assertStatus(422);

        $this->assertDatabaseCount('images', 0);
    }

    public function test_other_user_cannot_upload(): void
    {
        [, $other, $site] = $this->fixture();

        $this->actingAs($other);

        $this->upload($site, [
            'file' => $this->file($this->png()),
        ])->assertForbidden();

        $this->assertDatabaseCount('images', 0);
    }

    public function test_guest_cannot_upload(): void
    {
        [, , $site] = $this->fixture();

        $this->upload($site, [
            'file' => $this->file($this->png()),
        ])->assertUnauthorized();

        $this->assertDatabaseCount('images', 0);
    }

    public function test_other_user_cannot_download(): void
    {
        [$owner, $other, $site] = $this->fixture();

        $this->actingAs($owner);

        $result = $this->upload($site, [
            'file' => $this->file($this->png()),
        ])->assertCreated();

        $this->actingAs($other)
            ->getJson($result->json('url'))
            ->assertForbidden();

        $this->assertDatabaseCount('images', 1);
    }

    public function test_guest_cannot_download(): void
    {
        [$owner, , $site] = $this->fixture();

        $this->actingAs($owner);

        $result = $this->upload($site, [
            'file' => $this->file($this->png()),
        ])->assertCreated();

        $this->app['auth']->forgetGuards();

        $this->getJson($result->json('url'))
            ->assertUnauthorized();
    }

    public function test_missing_image_returns_404(): void
    {
        [$owner] = $this->fixture();

        $this->actingAs($owner)
            ->getJson('/images/999999999')
            ->assertNotFound();
    }

    public function test_overflow_image_id_returns_404(): void
    {
        [$owner] = $this->fixture();

        $this->actingAs($owner)
            ->getJson('/images/99999999999999999999999999')
            ->assertNotFound();
    }
}